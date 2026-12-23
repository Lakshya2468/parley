-- New tables stay closed to Supabase's public Data API, like the rest (see 0001_rls.sql).
ALTER TABLE "auth_tokens" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "bookings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "connections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "promises" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- Shared webhooks (one Meta app, one Slack app) find the agent by the account that received the message.
CREATE INDEX "agents_whatsapp_idx" ON "agents" ((channels->'whatsapp'->>'phoneNumberId'));--> statement-breakpoint
CREATE INDEX "agents_messenger_idx" ON "agents" ((channels->'messenger'->>'pageId'));--> statement-breakpoint
CREATE INDEX "agents_instagram_idx" ON "agents" ((channels->'instagram'->>'igId'));--> statement-breakpoint
CREATE INDEX "agents_slack_idx" ON "agents" ((channels->'slack'->>'teamId'));
