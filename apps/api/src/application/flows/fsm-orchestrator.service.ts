import { FlowDefinitionSchema } from '@san/contracts';
import type { Redis } from 'ioredis';
import {
  detectMenuChoice,
  evaluateStateTransition,
  findMatchingTrigger,
  isConversationExpired,
  type FsmInputEvent,
} from '../../domain/fsm/evaluator.js';
import type { DbClient, schema } from '../../infrastructure/db/client.js';
import type { QueueManager } from '../../infrastructure/queue/queues.js';
import { publishLiveEvent } from '../../infrastructure/redis/client.js';
import { FsmActionRunner } from './fsm-action-runner.js';
import { FsmRepository } from './fsm-repository.js';

export class FsmOrchestratorService {
  private readonly actionRunner: FsmActionRunner;
  private readonly repo: FsmRepository;

  constructor(
    db: DbClient,
    private readonly redis: Redis,
    queueManager: QueueManager,
    encryptionKey: string,
    allowPrivateHttp = false
  ) {
    this.actionRunner = new FsmActionRunner(db, queueManager, encryptionKey, allowPrivateHttp);
    this.repo = new FsmRepository(db);
  }

  async handleInboundMessage(params: {
    readonly sessionId: string;
    readonly fromJid: string;
    readonly text: string | null;
    readonly requestId: string;
  }): Promise<void> {
    const textValue = (params.text ?? '').trim();

    for (let attempt = 0; attempt < 3; attempt++) {
      const activeConv = await this.repo.findActiveConversation(params.sessionId, params.fromJid);
      if (activeConv) {
        if (isConversationExpired(activeConv.expiresAt)) {
          await this.repo.expireConversation(activeConv.id, activeConv.version);
          break;
        }
        const ok = await this.advanceActiveConversation({
          conv: activeConv,
          event: { kind: 'text', value: textValue },
          remoteJid: params.fromJid,
          requestId: params.requestId,
        });
        if (ok) return;
        continue;
      }
      break;
    }

    if (!textValue) return;
    await this.tryStartNewFlow(params.sessionId, params.fromJid, textValue, params.requestId);
  }

  async handlePollVote(params: {
    readonly sessionId: string;
    readonly fromJid: string;
    readonly selectedOptions: readonly string[];
    readonly requestId: string;
  }): Promise<void> {
    const choice = params.selectedOptions[0] ?? '';
    for (let attempt = 0; attempt < 3; attempt++) {
      const activeConv = await this.repo.findActiveConversation(params.sessionId, params.fromJid);
      if (!activeConv || isConversationExpired(activeConv.expiresAt)) return;
      const ok = await this.advanceActiveConversation({
        conv: activeConv,
        event: { kind: 'poll_vote', value: choice },
        remoteJid: params.fromJid,
        requestId: params.requestId,
      });
      if (ok) return;
    }
  }

  async tryOptimisticTransition(
    conversationId: string,
    expectedVersion: number,
    nextState: string,
    nextStatus: 'active' | 'completed',
    context: Record<string, unknown>,
    expiresAt: Date
  ): Promise<boolean> {
    return this.repo.tryOptimisticTransition(
      conversationId,
      expectedVersion,
      nextState,
      nextStatus,
      context,
      expiresAt
    );
  }

  private async tryStartNewFlow(
    sessionId: string,
    remoteJid: string,
    textValue: string,
    requestId: string
  ): Promise<void> {
    const candidates = await this.repo.listCandidateFlows(sessionId);

    for (const candidate of candidates) {
      const parsed = FlowDefinitionSchema.safeParse(candidate.version.definition);
      if (!parsed.success) continue;
      const def = parsed.data;
      const trigger = findMatchingTrigger(def, textValue);
      if (!trigger) continue;

      const conv = await this.repo.createConversation({
        sessionId,
        remoteJid,
        flowId: candidate.flow.id,
        flowVersion: candidate.flow.activeVersion,
        initialState: trigger.initialState,
        triggerText: textValue,
        expiresAt: new Date(Date.now() + def.ttlSeconds * 1000),
      });
      if (!conv) return;

      await publishLiveEvent(this.redis, {
        type: 'flow.transition',
        sessionId,
        appId: candidate.flow.appId,
        payload: { conversationId: conv.id, state: conv.currentState, event: 'triggered' },
        timestamp: new Date().toISOString(),
      });

      await this.actionRunner.executeActions(
        {
          actions: def.states[trigger.initialState]?.onEnter ?? [],
          sessionId,
          appId: candidate.flow.appId,
          remoteJid,
          convId: conv.id,
          requestId,
        },
        this.onWebhookFollowup
      );
      return;
    }
  }

  private readonly onWebhookFollowup = async (
    convId: string,
    remoteJid: string,
    kind: 'webhook_ok' | 'webhook_error',
    requestId: string
  ): Promise<void> => {
    const fresh = await this.repo.findConversationById(convId);
    if (fresh && fresh.status === 'active') {
      await this.advanceActiveConversation({ conv: fresh, event: { kind }, remoteJid, requestId });
    }
  };

  private async advanceActiveConversation(params: {
    readonly conv: typeof schema.flowConversations.$inferSelect;
    readonly event: FsmInputEvent;
    readonly remoteJid: string;
    readonly requestId: string;
  }): Promise<boolean> {
    const loaded = await this.repo.loadFlowVersionDefinition(params.conv.flowId, params.conv.flowVersion);
    if (!loaded) return true;

    const stateDef = loaded.definition.states[params.conv.currentState];
    if (!stateDef) return true;

    let transition = null;
    if (params.event.kind === 'text') {
      const choice = detectMenuChoice(params.event.value);
      if (choice) transition = evaluateStateTransition(stateDef, { kind: 'menu_choice', value: choice });
      if (!transition) transition = evaluateStateTransition(stateDef, params.event);
    } else {
      transition = evaluateStateTransition(stateDef, params.event);
    }
    if (!transition) return true;

    const endsNow = (transition.actions ?? []).some((a) => a.type === 'end');
    const nextStatus = endsNow ? 'completed' : 'active';
    const expiresAt = new Date(Date.now() + loaded.definition.ttlSeconds * 1000);
    const updatedCtx = { ...params.conv.context, lastInput: params.event.value ?? null };

    const updated = await this.tryOptimisticTransition(
      params.conv.id,
      params.conv.version,
      transition.nextState,
      nextStatus,
      updatedCtx,
      expiresAt
    );
    if (!updated) return false;

    await publishLiveEvent(this.redis, {
      type: 'flow.transition',
      sessionId: params.conv.sessionId,
      appId: loaded.appId,
      payload: {
        conversationId: params.conv.id,
        from: params.conv.currentState,
        to: transition.nextState,
        status: nextStatus,
      },
      timestamp: new Date().toISOString(),
    });

    const actions = [...(transition.actions ?? [])];
    if (transition.nextState !== params.conv.currentState && nextStatus === 'active') {
      actions.push(...(loaded.definition.states[transition.nextState]?.onEnter ?? []));
    }

    await this.actionRunner.executeActions(
      {
        actions,
        sessionId: params.conv.sessionId,
        appId: loaded.appId,
        remoteJid: params.remoteJid,
        convId: params.conv.id,
        requestId: params.requestId,
      },
      this.onWebhookFollowup
    );
    return true;
  }
}
