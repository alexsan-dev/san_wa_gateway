import type { FlowAction } from '@san/contracts';
import { and, eq, sql } from 'drizzle-orm';
import { computeHmacSha256, decryptSecret } from '../../infrastructure/crypto/secrets.js';
import { schema, type DbClient } from '../../infrastructure/db/client.js';
import type { QueueManager } from '../../infrastructure/queue/queues.js';
import { SsrfBlockedError, safeFetch } from '../../infrastructure/security/ssrf-guard.js';
import { utcDayBucket, utcMonthBucket } from '../apps/quotas.service.js';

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
    private readonly encryptionKey: string,
    private readonly allowPrivateHttp = false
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

      const now = new Date();
      const day = utcDayBucket(now);
      const month = utcMonthBucket(now);

      const enqueued = await this.db.transaction(async (trx) => {
        const quotaRes = await trx.execute(sql`
          UPDATE app_session_quotas
          SET
            daily_used = (CASE WHEN day_bucket = ${day} THEN daily_used ELSE 0 END) + 1,
            monthly_used = (CASE WHEN month_bucket = ${month} THEN monthly_used ELSE 0 END) + 1,
            day_bucket = ${day},
            month_bucket = ${month}
          WHERE app_id = ${params.appId}::uuid
            AND session_id = ${params.sessionId}::uuid
            AND EXISTS (
              SELECT 1 FROM wa_sessions
              WHERE id = ${params.sessionId}::uuid
                AND status = 'active'
                AND (timelock_until IS NULL OR timelock_until <= NOW())
            )
            AND (CASE WHEN day_bucket = ${day} THEN daily_used ELSE 0 END) < daily_limit
            AND (CASE WHEN month_bucket = ${month} THEN monthly_used ELSE 0 END) < monthly_limit
          RETURNING id
        `);
        if (quotaRes.rows.length === 0) {
          await trx.insert(schema.auditLogs).values({
            actorType: 'system',
            actorId: 'fsm_action_runner',
            action: 'FLOW_REPLY_QUOTA_BLOCKED',
            targetType: 'flow_conversation',
            targetId: params.convId,
            requestId: params.requestId,
            meta: { appId: params.appId, sessionId: params.sessionId },
          });
          return null;
        }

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

      if (!enqueued) continue;

      const queue = this.queueManager.getOutboundQueue(params.sessionId);
      await queue.add(
        'send',
        {
          messageId: enqueued.msg.id,
          outboxId: enqueued.outboxId,
          sessionId: params.sessionId,
          appId: params.appId,
          toJid: params.remoteJid,
          msgType,
          payload,
          enqueuedAt: now.toISOString(),
        },
        { jobId: `msg-${enqueued.msg.id}` }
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

    let shouldSign = false;
    if (targetApp?.webhookUrl && targetApp.webhookSecretEnc) {
      try {
        shouldSign = new URL(targetUrl).origin === new URL(targetApp.webhookUrl).origin;
      } catch {
        shouldSign = false;
      }
    }

    const secret =
      shouldSign && targetApp?.webhookSecretEnc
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
    const timeoutMs = Math.min(action.timeoutMs, 3000);

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await safeFetch(targetUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(sig ? { 'X-WA-Signature-256': sig } : {}),
          },
          body: rawBody,
          timeoutMs,
          allowPrivateHttp: this.allowPrivateHttp,
        });
        if (res.ok) return true;
      } catch (err) {
        if (err instanceof SsrfBlockedError) return false;
      }
    }
    return false;
  }
}
