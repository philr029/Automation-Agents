CREATE TABLE "actions" (
	"id" text PRIMARY KEY NOT NULL,
	"enquiry_id" text,
	"type" text NOT NULL,
	"rule_id" text,
	"summary" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"idempotency_key" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"dry_run" boolean DEFAULT true NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"result" jsonb,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"executed_at" timestamp with time zone,
	CONSTRAINT "actions_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"seq" serial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor" text NOT NULL,
	"action" text NOT NULL,
	"entity_type" text,
	"entity_id" text,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"prev_hash" text NOT NULL,
	"hash" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "automation_rules" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"trigger" text NOT NULL,
	"conditions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"action" text NOT NULL,
	"params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"dry_run" boolean DEFAULT true NOT NULL,
	"requires_approval" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 100 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "crm_records" (
	"entity" text NOT NULL,
	"id" text NOT NULL,
	"data" jsonb NOT NULL,
	"email_norm" text,
	"phone_norm" text,
	"name_norm" text,
	"source_ref" text,
	"regarding_id" text,
	"created_on" timestamp with time zone,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "crm_records_entity_id_pk" PRIMARY KEY("entity","id")
);
--> statement-breakpoint
CREATE TABLE "enquiries" (
	"id" text PRIMARY KEY NOT NULL,
	"ref" serial NOT NULL,
	"original_source" text NOT NULL,
	"ingestion_channel" text NOT NULL,
	"website" text,
	"form_name" text,
	"contact_name" text,
	"email" text,
	"email_norm" text,
	"phone" text,
	"phone_norm" text,
	"company" text,
	"description" text,
	"product_service" text,
	"department" text,
	"submitted_at" timestamp with time zone NOT NULL,
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"campaign" jsonb,
	"consent" jsonb,
	"category" text DEFAULT 'new_sales_enquiry' NOT NULL,
	"category_confidence" real,
	"status" text DEFAULT 'awaiting_processing' NOT NULL,
	"explanation" text DEFAULT 'Received; not yet reconciled.' NOT NULL,
	"evidence" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"flags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"validation" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"match_confidence" real,
	"dynamics_lead_id" text,
	"dynamics_contact_id" text,
	"dynamics_account_id" text,
	"dynamics_task_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"assigned_owner" text,
	"recommendation" jsonb,
	"provenance" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"inferred" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"last_reconciled_at" timestamp with time zone,
	"first_reconciled_ok_at" timestamp with time zone,
	"resolved_at" timestamp with time zone,
	"resolved_by" text,
	"resolution" text
);
--> statement-breakpoint
CREATE TABLE "event_refs" (
	"event_id" text NOT NULL,
	"enquiry_id" text NOT NULL,
	"key" text NOT NULL,
	"value" text NOT NULL,
	CONSTRAINT "event_refs_event_id_key_pk" PRIMARY KEY("event_id","key")
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"dedupe_key" text,
	"status" text DEFAULT 'queued' NOT NULL,
	"run_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"locked_at" timestamp with time zone,
	"locked_by" text,
	"last_error" text,
	"result" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "jobs_dedupe_key_unique" UNIQUE("dedupe_key")
);
--> statement-breakpoint
CREATE TABLE "reports" (
	"id" text PRIMARY KEY NOT NULL,
	"report_date" text NOT NULL,
	"generated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"data" jsonb NOT NULL,
	"delivery" text DEFAULT 'not_sent' NOT NULL,
	"delivery_detail" text,
	CONSTRAINT "reports_report_date_unique" UNIQUE("report_date")
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text
);
--> statement-breakpoint
CREATE TABLE "source_events" (
	"id" text PRIMARY KEY NOT NULL,
	"source_id" text NOT NULL,
	"source_record_id" text NOT NULL,
	"enquiry_id" text,
	"role" text DEFAULT 'primary' NOT NULL,
	"original_source" text NOT NULL,
	"ingestion_channel" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"email_norm" text,
	"phone_norm" text,
	"data" jsonb NOT NULL,
	"correlation" jsonb,
	"link" text
);
--> statement-breakpoint
CREATE TABLE "sources" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"mode" text DEFAULT 'mock' NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"department" text,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"secrets_enc" text,
	"poll_minutes" integer DEFAULT 15 NOT NULL,
	"status" text DEFAULT 'unknown' NOT NULL,
	"auth_status" text DEFAULT 'unknown' NOT NULL,
	"last_attempt_at" timestamp with time zone,
	"last_success_at" timestamp with time zone,
	"last_record_at" timestamp with time zone,
	"last_error" text,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"checkpoint" jsonb,
	"throttled_until" timestamp with time zone,
	"throttle_count" integer DEFAULT 0 NOT NULL,
	"last_latency_ms" integer,
	"records_retrieved" integer DEFAULT 0 NOT NULL,
	"records_processed" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sources_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "sync_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"source_id" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"status" text NOT NULL,
	"trigger" text DEFAULT 'schedule' NOT NULL,
	"retrieved" integer DEFAULT 0 NOT NULL,
	"created" integer DEFAULT 0 NOT NULL,
	"duplicates" integer DEFAULT 0 NOT NULL,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "webhook_deliveries" (
	"source_id" text NOT NULL,
	"delivery_id" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "webhook_deliveries_source_id_delivery_id_pk" PRIMARY KEY("source_id","delivery_id")
);
--> statement-breakpoint
CREATE INDEX "actions_status" ON "actions" USING btree ("status");--> statement-breakpoint
CREATE INDEX "actions_enquiry" ON "actions" USING btree ("enquiry_id");--> statement-breakpoint
CREATE INDEX "audit_entity" ON "audit_log" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "audit_at" ON "audit_log" USING btree ("at");--> statement-breakpoint
CREATE INDEX "crm_email" ON "crm_records" USING btree ("entity","email_norm");--> statement-breakpoint
CREATE INDEX "crm_phone" ON "crm_records" USING btree ("entity","phone_norm");--> statement-breakpoint
CREATE INDEX "crm_ref" ON "crm_records" USING btree ("source_ref");--> statement-breakpoint
CREATE INDEX "crm_regarding" ON "crm_records" USING btree ("regarding_id");--> statement-breakpoint
CREATE INDEX "crm_created" ON "crm_records" USING btree ("entity","created_on");--> statement-breakpoint
CREATE INDEX "enq_status" ON "enquiries" USING btree ("status");--> statement-breakpoint
CREATE INDEX "enq_submitted" ON "enquiries" USING btree ("submitted_at");--> statement-breakpoint
CREATE INDEX "enq_email" ON "enquiries" USING btree ("email_norm");--> statement-breakpoint
CREATE INDEX "enq_phone" ON "enquiries" USING btree ("phone_norm");--> statement-breakpoint
CREATE INDEX "ref_lookup" ON "event_refs" USING btree ("key","value");--> statement-breakpoint
CREATE INDEX "jobs_due" ON "jobs" USING btree ("status","run_at");--> statement-breakpoint
CREATE UNIQUE INDEX "event_dedupe" ON "source_events" USING btree ("source_id","source_record_id");--> statement-breakpoint
CREATE INDEX "event_enquiry" ON "source_events" USING btree ("enquiry_id");--> statement-breakpoint
CREATE INDEX "event_email" ON "source_events" USING btree ("email_norm");--> statement-breakpoint
CREATE INDEX "event_time" ON "source_events" USING btree ("occurred_at");--> statement-breakpoint
CREATE INDEX "sync_runs_source" ON "sync_runs" USING btree ("source_id","started_at");