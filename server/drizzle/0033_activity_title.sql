-- The user's own name for one activity ("Sunday morning walk"). Null when they gave none.
ALTER TABLE "exercise_logs" ADD COLUMN "title" text;
