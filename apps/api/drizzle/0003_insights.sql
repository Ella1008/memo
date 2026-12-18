CREATE TABLE "chat_metrics" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"date" date NOT NULL,
	"utterances" integer NOT NULL,
	"chars" integer NOT NULL,
	"richness" double precision NOT NULL,
	"repeat_ratio" double precision NOT NULL,
	"chars_per_minute" double precision,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chats" ADD COLUMN "speech_chars" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "chats" ADD COLUMN "speech_ms" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_reports" ADD COLUMN "overview" jsonb;--> statement-breakpoint
ALTER TABLE "materials" ADD COLUMN "tags" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "materials" ADD COLUMN "era_guess" integer;--> statement-breakpoint
ALTER TABLE "materials" ADD COLUMN "tag_source" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_metrics" ADD CONSTRAINT "chat_metrics_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;