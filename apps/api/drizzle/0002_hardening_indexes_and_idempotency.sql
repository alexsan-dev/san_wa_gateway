CREATE INDEX IF NOT EXISTS "idx_audit_logs_created_desc" ON "audit_logs" USING btree ("created_at" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_messages_session_dir_status_created" ON "messages" USING btree ("session_id", "direction", "status", "created_at" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_outbox_events_kind_status_retry" ON "outbox_events" USING btree ("kind", "status", "next_retry_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_messages_app_idempotency_key" ON "messages" USING btree ("app_id", "idempotency_key") WHERE "idempotency_key" IS NOT NULL;--> statement-breakpoint
DROP INDEX IF EXISTS "uq_messages_idempotency_key";
