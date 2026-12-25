ALTER TYPE "public"."otp_purpose_type" ADD VALUE 'client';--> statement-breakpoint
CREATE TABLE "chat_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dietitian_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"sender_id" uuid NOT NULL,
	"body" text NOT NULL,
	"reaction" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"delivered_at" timestamp with time zone,
	"read_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "dietitian_clients" ALTER COLUMN "status" SET DEFAULT 'active';--> statement-breakpoint
ALTER TABLE "dietitian_clients" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "meal_plans" ADD COLUMN "created_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_dietitian_id_profiles_id_fk" FOREIGN KEY ("dietitian_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_client_id_profiles_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_sender_id_profiles_id_fk" FOREIGN KEY ("sender_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_messages_thread_idx" ON "chat_messages" USING btree ("dietitian_id","client_id","created_at");--> statement-breakpoint
CREATE INDEX "chat_messages_client_idx" ON "chat_messages" USING btree ("client_id","dietitian_id","created_at");--> statement-breakpoint
CREATE INDEX "chat_messages_sender_idx" ON "chat_messages" USING btree ("sender_id","created_at");--> statement-breakpoint
ALTER TABLE "meal_plans" ADD CONSTRAINT "meal_plans_created_by_user_id_profiles_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Hand-written: the ask-and-accept flow is gone. A request nobody answered is dropped, and a
-- link that was accepted without a date gets one.
delete from public.dietitian_clients where status <> 'active';
--> statement-breakpoint
update public.dietitian_clients set accepted_at = created_at where accepted_at is null;
--> statement-breakpoint
-- Hand-written: keep Supabase's data API locked out of the new table.
alter table public.chat_messages enable row level security;
--> statement-breakpoint
revoke all on public.chat_messages from anon, authenticated;
