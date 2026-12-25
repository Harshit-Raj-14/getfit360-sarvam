CREATE TYPE "public"."otp_purpose_type" AS ENUM('login', 'link');--> statement-breakpoint
ALTER TABLE "otp_codes" ADD COLUMN "purpose" "otp_purpose_type" DEFAULT 'login' NOT NULL;--> statement-breakpoint
ALTER TABLE "otp_codes" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "otp_codes" ADD CONSTRAINT "otp_codes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;