ALTER TABLE "profiles" ADD COLUMN "username" text;--> statement-breakpoint
CREATE UNIQUE INDEX "profiles_username_key" ON "profiles" USING btree (lower("username"));