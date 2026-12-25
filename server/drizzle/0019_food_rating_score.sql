ALTER TABLE "foods" ADD COLUMN "rating_score" numeric(3, 1);--> statement-breakpoint
CREATE INDEX "foods_rating_idx" ON "foods" USING btree ("rating_score");--> statement-breakpoint
CREATE INDEX "foods_category_rating_idx" ON "foods" USING btree ("category","rating_score");