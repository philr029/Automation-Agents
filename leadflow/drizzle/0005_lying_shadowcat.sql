CREATE TABLE "booking_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"reference" text NOT NULL,
	"site_id" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"session_id" text NOT NULL,
	"course_title" text,
	"starts_at" text,
	"places" integer NOT NULL,
	"contact" jsonb NOT NULL,
	"organisation" text,
	"status" text NOT NULL,
	"availability" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	"decided_by" text,
	CONSTRAINT "booking_requests_reference_unique" UNIQUE("reference")
);
--> statement-breakpoint
CREATE TABLE "catalog_records" (
	"source_id" text NOT NULL,
	"entity" text NOT NULL,
	"external_id" text NOT NULL,
	"data" jsonb NOT NULL,
	"hash" text NOT NULL,
	"gone" boolean DEFAULT false NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "catalog_records_source_id_entity_external_id_pk" PRIMARY KEY("source_id","entity","external_id")
);
--> statement-breakpoint
CREATE TABLE "catalog_syncs" (
	"id" serial PRIMARY KEY NOT NULL,
	"source_id" text NOT NULL,
	"entity" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"ok" boolean NOT NULL,
	"read" integer DEFAULT 0 NOT NULL,
	"changed" integer DEFAULT 0 NOT NULL,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "portal_access" (
	"email" text PRIMARY KEY NOT NULL,
	"organisation" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text
);
--> statement-breakpoint
CREATE TABLE "publications" (
	"id" text PRIMARY KEY NOT NULL,
	"version" serial NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"changes" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	"decided_by" text,
	"note" text
);
--> statement-breakpoint
CREATE TABLE "published_items" (
	"kind" text NOT NULL,
	"external_id" text NOT NULL,
	"data" jsonb NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "published_items_kind_external_id_pk" PRIMARY KEY("kind","external_id")
);
--> statement-breakpoint
ALTER TABLE "wp_sites" ADD COLUMN "portal_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "wp_sites" ADD COLUMN "lead_source_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "booking_requests_idem" ON "booking_requests" USING btree ("site_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "booking_requests_status" ON "booking_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "catalog_syncs_at" ON "catalog_syncs" USING btree ("source_id","entity","at");--> statement-breakpoint
CREATE INDEX "publications_kind" ON "publications" USING btree ("kind","status");