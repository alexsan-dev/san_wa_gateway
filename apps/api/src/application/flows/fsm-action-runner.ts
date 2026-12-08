import type { FlowAction } from '@san/contracts';
import { and, eq } from 'drizzle-orm';
import { computeHmacSha256, decryptSecret } from '../../infrastructure/crypto/secrets.js';
import { schema, type DbClient } from '../../infrastructure/db/client.js';
import type { QueueManager } from '../../infrastructure/queue/queues.js';

export interface FlowActionExecutionParams {
  readonly actions: readonly FlowAction[];
  readonly sessionId: string;
  readonly appId: string;
  readonly remoteJid: string;
  readonly convId: string;
  readonly requestId: string;
}

export class FsmActionRunner {
  constructor(
    private readonly db: DbClient,
    private readonly queueManager: QueueManager,
    private readonly encryptionKey: string
  ) {}

  async executeActions(
    params: FlowActionExecutionParams,
    onWebhookFollowup: (convId: string, remoteJid: string, kind: 'webhook_ok' | 'webhook_error', requestId: string) => Promise<void>
  ): Promise<void> {
    for (const action of params.actions) {
      if (action.type === 'end') {
        await this.db
          .update(schema.flowConversations)
          .set({ status: 'completed', updatedAt: new Date() })
          .where(and(eq(schema.flowConversations.id, params.convId), eq(schema.flowConversations.status, 'active')));
        continue;
      }

      if (action.type === 'webhook_call') {
        const ok = await this.fireWebhookAction(action, params);
        await onWebhookFollowup(params.convId, params.remoteJid, ok ? 'webhook_ok' : 'webhook_error', params.requestId);
        continue;
      }

      const msgType = action.type === 'reply_menu' ? 'menu' : action.type === 'reply_poll' ? 'poll' : 'text';
      const payload =
        action.type === 'reply_text'
          ? { type: 'text', text: action.text }
          : action.type === 'reply_menu'
            ? {
                type: 'menu',
                header: action.header,
                body: action.body,
                footer: action.footer,
                items: action.items,
              }
            : {
                type: 'poll',
                question: action.question,
                options: action.options,
                selectableCount: action.selectableCount,
              };

      const { msg, outboxId } = await this.db.transaction(async (trx) => {
        const [insertedMsg] = await trx
          .insert(schema.messages)
          .values({
            sessionId: params.sessionId,
            appId: params.appId,
            direction: 'outbound',
            remoteJid: params.remoteJid,
            msgType,
            payload,
            status: 'queued',
          })
          .returning();

        const [ob] = await trx
          .insert(schema.outboxEvents)
          .values({
            appId: params.appId,
            kind: 'outbound_job',
            eventType: 'flow.reply',
            payload: { messageId: insertedMsg!.id, sessionId: params.sessionId },
            status: 'pending',
          })
          .returning({ id: schema.outboxEvents.id });
        return { msg: insertedMsg!, outboxId: ob!.id };
      });

      const queue = this.queueManager.getOutboundQueue(params.sessionId);
      await queue.add(
        'send',
        {
          messageId: msg.id,
          outboxId,
          sessionId: params.sessionId,
          appId: params.appId,
          toJid: params.remoteJid,
          msgType,
          payload,
          enqueuedAt: new Date().toISOString(),
        },
        { jobId: `msg-${msg.id}` }
      );
    }
  }

  private async fireWebhookAction(
    action: Extract<FlowAction, { type: 'webhook_call' }>,
    params: { sessionId: string; appId: string; remoteJid: string; convId: string }
  ): Promise<boolean> {
    const appRows = await this.db
      .select()
      .from(schema.apps)
      .where(eq(schema.apps.id, params.appId))
      .limit(1);
    const targetApp = appRows[0];
    const targetUrl = action.url ?? targetApp?.webhookUrl ?? null;
    if (!targetUrl) return false;

    const secret = targetApp?.webhookSecretEnc
      ? decryptSecret(targetApp.webhookSecretEnc, this.encryptionKey)
      : '';
    const rawBody = JSON.stringify({
      event: action.event,
      conversationId: params.convId,
      sessionId: params.sessionId,
      fromJid: params.remoteJid,
      timestamp: new Date().toISOString(),
    });
    const sig = secret ? computeHmacSha256(secret, rawBody) : '';

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(targetUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(sig ? { 'X-WA-Signature-256': sig } : {}),
          },
          body: rawBody,
          signal: AbortSignal.timeout(action.timeoutMs),
        });
        if (res.ok) return true;
      } catch {
        // retry once on timeout or network error
      }
    }
    return false;
  }
}
