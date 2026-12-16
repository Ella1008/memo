CREATE TABLE "activity_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"event_id" text NOT NULL,
	"status" text NOT NULL,
	"completed_at" timestamp with time zone,
	"remind_at" timestamp with time zone,
	"participation" text,
	"mood" text,
	"checked" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "care_records" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"date" date NOT NULL,
	"memory" text NOT NULL,
	"mood" text NOT NULL,
	"sleep" text NOT NULL,
	"medication" text NOT NULL,
	"self_care" text NOT NULL,
	"note" text NOT NULL,
	"author" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "calendar_events" ADD COLUMN "category" text DEFAULT 'life' NOT NULL;--> statement-breakpoint
ALTER TABLE "calendar_events" ADD COLUMN "bring" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "calendar_events" ADD COLUMN "remind_minutes" integer DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE "calendar_events" ADD COLUMN "speech" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_event_id_calendar_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."calendar_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_records" ADD CONSTRAINT "care_records_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "activity_logs_event" ON "activity_logs" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "activity_logs_elder" ON "activity_logs" USING btree ("elder_id");--> statement-breakpoint
CREATE INDEX "care_records_elder_date" ON "care_records" USING btree ("elder_id","date");