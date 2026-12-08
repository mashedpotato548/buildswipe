CREATE TABLE "decisions" (
	"request_id" uuid NOT NULL,
	"id" text NOT NULL,
	"org_id" uuid NOT NULL,
	"user_id" uuid,
	"action" text NOT NULL,
	"round" integer NOT NULL,
	"outcome" text,
	"blockers" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "decisions_request_id_id_pk" PRIMARY KEY("request_id","id")
);
--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "merge_method" text DEFAULT 'squash' NOT NULL;--> statement-breakpoint
ALTER TABLE "requests" ADD COLUMN "card" jsonb;--> statement-breakpoint
ALTER TABLE "requests" ADD COLUMN "card_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "requests" ADD COLUMN "decision" text;--> statement-breakpoint
ALTER TABLE "requests" ADD COLUMN "decided_by" uuid;--> statement-breakpoint
ALTER TABLE "requests" ADD COLUMN "decision_reason" text;--> statement-breakpoint
ALTER TABLE "requests" ADD COLUMN "decision_note" text;--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_request_id_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "decisions_org_idx" ON "decisions" USING btree ("org_id","created_at");--> statement-breakpoint
ALTER TABLE "requests" ADD CONSTRAINT "requests_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;