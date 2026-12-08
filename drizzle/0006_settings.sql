ALTER TABLE "orgs" ADD COLUMN "demo_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "max_diff_lines" integer;--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "validator_ids" jsonb;