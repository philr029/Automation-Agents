CREATE TABLE "connector_states" (
	"key" text PRIMARY KEY NOT NULL,
	"enabled" boolean NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text
);
--> statement-breakpoint
CREATE TABLE "dataverse_tables" (
	"source_id" text NOT NULL,
	"logical_name" text NOT NULL,
	"display_name" text,
	"entity_set_name" text,
	"custom" boolean DEFAULT false NOT NULL,
	"primary_id" text,
	"primary_name" text,
	"detail" jsonb,
	"discovered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"detail_at" timestamp with time zone,
	CONSTRAINT "dataverse_tables_source_id_logical_name_pk" PRIMARY KEY("source_id","logical_name")
);
--> statement-breakpoint
CREATE TABLE "entity_mappings" (
	"id" text PRIMARY KEY NOT NULL,
	"source_id" text NOT NULL,
	"entity" text NOT NULL,
	"table_name" text NOT NULL,
	"columns" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"choice_maps" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"mode" text DEFAULT 'read' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text
);
--> statement-breakpoint
CREATE TABLE "wp_nonces" (
	"site_id" text NOT NULL,
	"nonce" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wp_nonces_site_id_nonce_pk" PRIMARY KEY("site_id","nonce")
);
--> statement-breakpoint
CREATE TABLE "wp_reports" (
	"id" serial PRIMARY KEY NOT NULL,
	"site_id" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"plugin" text NOT NULL,
	"level" text NOT NULL,
	"code" text NOT NULL,
	"message" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wp_sites" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"url" text NOT NULL,
	"environment" text DEFAULT 'sandbox' NOT NULL,
	"key_id" text NOT NULL,
	"secret_enc" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"status" text DEFAULT 'unknown' NOT NULL,
	"last_seen_at" timestamp with time zone,
	"last_error" text,
	"info" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "wp_sites_key_id_unique" UNIQUE("key_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "entity_mapping_unique" ON "entity_mappings" USING btree ("source_id","entity");--> statement-breakpoint
CREATE INDEX "wp_nonces_at" ON "wp_nonces" USING btree ("at");--> statement-breakpoint
CREATE INDEX "wp_reports_site" ON "wp_reports" USING btree ("site_id","at");