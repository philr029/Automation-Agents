CREATE TABLE "notifications" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"severity" text DEFAULT 'warning' NOT NULL,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"link" text,
	"entity_type" text,
	"entity_id" text,
	"department" text,
	"dedupe_key" text NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	"suppressed" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"first_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_at" timestamp with time zone DEFAULT now() NOT NULL,
	"acknowledged_by" text,
	"acknowledged_at" timestamp with time zone,
	"cooldown_until" timestamp with time zone,
	"delivery" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "actions" ADD COLUMN "basis" text;--> statement-breakpoint
ALTER TABLE "enquiries" ADD COLUMN "ever_missing_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "enquiries" ADD COLUMN "sla" jsonb;--> statement-breakpoint
CREATE INDEX "notifications_status" ON "notifications" USING btree ("status","last_at");--> statement-breakpoint
CREATE INDEX "notifications_dedupe" ON "notifications" USING btree ("dedupe_key");