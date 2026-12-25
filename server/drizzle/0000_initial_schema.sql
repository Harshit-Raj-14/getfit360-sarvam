CREATE TYPE "public"."account_status_type" AS ENUM('active', 'suspended');--> statement-breakpoint
CREATE TYPE "public"."activity_level_type" AS ENUM('sedentary', 'light', 'moderate', 'active', 'very_active');--> statement-breakpoint
CREATE TYPE "public"."ai_input_kind" AS ENUM('text_input', 'image_input');--> statement-breakpoint
CREATE TYPE "public"."ai_status_type" AS ENUM('pending', 'succeeded', 'failed');--> statement-breakpoint
CREATE TYPE "public"."diet_preference_type" AS ENUM('no_preference', 'vegetarian', 'vegan', 'eggetarian', 'non_vegetarian');--> statement-breakpoint
CREATE TYPE "public"."food_source_type" AS ENUM('system', 'user', 'ai');--> statement-breakpoint
CREATE TYPE "public"."goal_kind" AS ENUM('lose', 'maintain', 'gain');--> statement-breakpoint
CREATE TYPE "public"."input_method_type" AS ENUM('typed', 'voice', 'camera', 'meal_plan', 'manual');--> statement-breakpoint
CREATE TYPE "public"."meal_kind" AS ENUM('breakfast', 'lunch', 'dinner', 'snack');--> statement-breakpoint
CREATE TYPE "public"."sex_type" AS ENUM('male', 'female', 'other');--> statement-breakpoint
CREATE TYPE "public"."suspended_by_type" AS ENUM('user', 'admin');--> statement-breakpoint
CREATE TYPE "public"."unit_system_type" AS ENUM('metric', 'imperial');--> statement-breakpoint
CREATE TABLE "ai_analyses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"input_type" "ai_input_kind" NOT NULL,
	"input_method" "input_method_type" NOT NULL,
	"input_text" text,
	"image_path" text,
	"status" "ai_status_type" DEFAULT 'pending' NOT NULL,
	"provider" text,
	"model" text,
	"result_items" jsonb,
	"error_message" text,
	"input_tokens" integer,
	"output_tokens" integer,
	"latency_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "favorite_foods" (
	"user_id" uuid NOT NULL,
	"food_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "favorite_foods_user_id_food_id_pk" PRIMARY KEY("user_id","food_id")
);
--> statement-breakpoint
CREATE TABLE "foods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" uuid,
	"source" "food_source_type" NOT NULL,
	"name" text NOT NULL,
	"brand" text,
	"serving_qty" numeric(8, 2) DEFAULT 1 NOT NULL,
	"serving_unit" text NOT NULL,
	"serving_grams" numeric(8, 2),
	"calories_kcal" numeric(7, 1) NOT NULL,
	"protein_g" numeric(6, 1) DEFAULT 0 NOT NULL,
	"carbs_g" numeric(6, 1) DEFAULT 0 NOT NULL,
	"fat_g" numeric(6, 1) DEFAULT 0 NOT NULL,
	"sugar_g" numeric(6, 1),
	"fiber_g" numeric(6, 1),
	"sodium_mg" numeric(7, 1),
	"is_verified" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "foods_system_has_no_owner_check" CHECK (("foods"."source" = 'system') = ("foods"."owner_user_id" is null))
);
--> statement-breakpoint
CREATE TABLE "meal_log_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"meal_log_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"food_id" uuid,
	"name" text NOT NULL,
	"quantity" numeric(8, 2) NOT NULL,
	"unit" text NOT NULL,
	"grams" numeric(8, 2),
	"calories_kcal" numeric(7, 1) NOT NULL,
	"protein_g" numeric(6, 1) DEFAULT 0 NOT NULL,
	"carbs_g" numeric(6, 1) DEFAULT 0 NOT NULL,
	"fat_g" numeric(6, 1) DEFAULT 0 NOT NULL,
	"sugar_g" numeric(6, 1),
	"fiber_g" numeric(6, 1),
	"sodium_mg" numeric(7, 1),
	"ai_confidence" numeric(3, 2),
	"sort_order" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "meal_log_items_confidence_check" CHECK ("meal_log_items"."ai_confidence" is null or "meal_log_items"."ai_confidence" between 0 and 1)
);
--> statement-breakpoint
CREATE TABLE "meal_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"meal_type" "meal_kind" NOT NULL,
	"log_date" date NOT NULL,
	"logged_at" timestamp with time zone DEFAULT now() NOT NULL,
	"input_method" "input_method_type" NOT NULL,
	"title" text,
	"remarks" text,
	"photo_path" text,
	"ai_analysis_id" uuid,
	"meal_plan_item_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "meal_plan_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"meal_plan_id" uuid NOT NULL,
	"day_index" smallint NOT NULL,
	"meal_type" "meal_kind" NOT NULL,
	"food_id" uuid,
	"name" text NOT NULL,
	"quantity" numeric(8, 2) NOT NULL,
	"unit" text NOT NULL,
	"grams" numeric(8, 2),
	"calories_kcal" numeric(7, 1) NOT NULL,
	"protein_g" numeric(6, 1) DEFAULT 0 NOT NULL,
	"carbs_g" numeric(6, 1) DEFAULT 0 NOT NULL,
	"fat_g" numeric(6, 1) DEFAULT 0 NOT NULL,
	"sugar_g" numeric(6, 1),
	"fiber_g" numeric(6, 1),
	"sodium_mg" numeric(7, 1),
	"sort_order" smallint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "meal_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" uuid,
	"name" text NOT NULL,
	"description" text,
	"is_template" boolean DEFAULT false NOT NULL,
	"duration_days" smallint DEFAULT 7 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "nutrition_goals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"goal_type" "goal_kind" NOT NULL,
	"target_weight_kg" numeric(5, 2),
	"weekly_pace_kg" numeric(3, 2),
	"calories_kcal" integer NOT NULL,
	"protein_g" numeric(6, 1) NOT NULL,
	"carbs_g" numeric(6, 1) NOT NULL,
	"fat_g" numeric(6, 1) NOT NULL,
	"sugar_g" numeric(6, 1),
	"fiber_g" numeric(6, 1),
	"sodium_mg" numeric(7, 1),
	"is_custom" boolean DEFAULT false NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "nutrition_goals_dates_check" CHECK ("nutrition_goals"."effective_to" is null or "nutrition_goals"."effective_to" >= "nutrition_goals"."effective_from")
);
--> statement-breakpoint
CREATE TABLE "profiles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"full_name" text,
	"date_of_birth" date,
	"sex" "sex_type",
	"height_cm" numeric(5, 2),
	"activity_level" "activity_level_type",
	"diet_preference" "diet_preference_type" DEFAULT 'no_preference' NOT NULL,
	"unit_system" "unit_system_type" DEFAULT 'metric' NOT NULL,
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"avatar_path" text,
	"status" "account_status_type" DEFAULT 'active' NOT NULL,
	"suspended_at" timestamp with time zone,
	"suspended_by" "suspended_by_type",
	"suspension_reason" text,
	"onboarding_completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_meal_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"meal_plan_id" uuid NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "weight_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"weight_kg" numeric(5, 2) NOT NULL,
	"logged_on" date NOT NULL,
	"remarks" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "weight_logs_user_day_key" UNIQUE("user_id","logged_on")
);
--> statement-breakpoint
ALTER TABLE "ai_analyses" ADD CONSTRAINT "ai_analyses_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorite_foods" ADD CONSTRAINT "favorite_foods_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorite_foods" ADD CONSTRAINT "favorite_foods_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_owner_user_id_profiles_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_log_items" ADD CONSTRAINT "meal_log_items_meal_log_id_meal_logs_id_fk" FOREIGN KEY ("meal_log_id") REFERENCES "public"."meal_logs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_log_items" ADD CONSTRAINT "meal_log_items_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_log_items" ADD CONSTRAINT "meal_log_items_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_logs" ADD CONSTRAINT "meal_logs_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_logs" ADD CONSTRAINT "meal_logs_ai_analysis_id_ai_analyses_id_fk" FOREIGN KEY ("ai_analysis_id") REFERENCES "public"."ai_analyses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_logs" ADD CONSTRAINT "meal_logs_meal_plan_item_id_meal_plan_items_id_fk" FOREIGN KEY ("meal_plan_item_id") REFERENCES "public"."meal_plan_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_plan_items" ADD CONSTRAINT "meal_plan_items_meal_plan_id_meal_plans_id_fk" FOREIGN KEY ("meal_plan_id") REFERENCES "public"."meal_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_plan_items" ADD CONSTRAINT "meal_plan_items_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_plans" ADD CONSTRAINT "meal_plans_owner_user_id_profiles_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nutrition_goals" ADD CONSTRAINT "nutrition_goals_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_id_users_id_fk" FOREIGN KEY ("id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_meal_plans" ADD CONSTRAINT "user_meal_plans_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_meal_plans" ADD CONSTRAINT "user_meal_plans_meal_plan_id_meal_plans_id_fk" FOREIGN KEY ("meal_plan_id") REFERENCES "public"."meal_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weight_logs" ADD CONSTRAINT "weight_logs_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_analyses_user_created_idx" ON "ai_analyses" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "foods_owner_idx" ON "foods" USING btree ("owner_user_id");--> statement-breakpoint
CREATE INDEX "meal_log_items_meal_idx" ON "meal_log_items" USING btree ("meal_log_id");--> statement-breakpoint
CREATE INDEX "meal_log_items_user_idx" ON "meal_log_items" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "meal_logs_user_date_idx" ON "meal_logs" USING btree ("user_id","log_date");--> statement-breakpoint
CREATE INDEX "meal_logs_user_logged_at_idx" ON "meal_logs" USING btree ("user_id","logged_at");--> statement-breakpoint
CREATE INDEX "meal_plan_items_plan_day_idx" ON "meal_plan_items" USING btree ("meal_plan_id","day_index","meal_type");--> statement-breakpoint
CREATE INDEX "meal_plans_owner_idx" ON "meal_plans" USING btree ("owner_user_id");--> statement-breakpoint
CREATE INDEX "nutrition_goals_user_from_idx" ON "nutrition_goals" USING btree ("user_id","effective_from");--> statement-breakpoint
CREATE UNIQUE INDEX "nutrition_goals_one_active_idx" ON "nutrition_goals" USING btree ("user_id") WHERE "nutrition_goals"."effective_to" is null;--> statement-breakpoint
CREATE INDEX "user_meal_plans_user_idx" ON "user_meal_plans" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "user_meal_plans_one_active_idx" ON "user_meal_plans" USING btree ("user_id") WHERE "user_meal_plans"."is_active";