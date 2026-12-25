-- Hand-written: the tables only the control panel uses take the cp_ prefix.
ALTER TABLE "panel_users" RENAME TO "cp_users";--> statement-breakpoint
ALTER TABLE "panel_settings" RENAME TO "cp_settings";--> statement-breakpoint
ALTER TABLE "panel_audit" RENAME TO "cp_audit";--> statement-breakpoint
ALTER TABLE "cp_users" RENAME CONSTRAINT "panel_users_email_unique" TO "cp_users_email_unique";--> statement-breakpoint
ALTER TABLE "cp_audit" RENAME CONSTRAINT "panel_audit_panel_user_id_panel_users_id_fk" TO "cp_audit_panel_user_id_cp_users_id_fk";--> statement-breakpoint
ALTER INDEX "panel_audit_created_idx" RENAME TO "cp_audit_created_idx";
