CREATE TABLE "audit_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"actor" text NOT NULL,
	"action" text NOT NULL,
	"target" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "calendar_events" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"title" text NOT NULL,
	"type" text NOT NULL,
	"date" date NOT NULL,
	"time" text,
	"note" text NOT NULL,
	"place_id" text,
	"address" text
);
--> statement-breakpoint
CREATE TABLE "chat_summaries" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"chat_id" text NOT NULL,
	"consent_id" text NOT NULL,
	"summary" text NOT NULL,
	"provider" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chats" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"language" text NOT NULL,
	"turns" jsonb NOT NULL,
	"turn_count" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"last_active_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "consent_records" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"scope" text NOT NULL,
	"granted" boolean NOT NULL,
	"granted_by" text NOT NULL,
	"user_id" text,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "daily_reports" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"date" date NOT NULL,
	"sections" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "device_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"battery" integer NOT NULL,
	"message" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "device_status" (
	"elder_id" text PRIMARY KEY NOT NULL,
	"battery" integer NOT NULL,
	"dock" text NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "elders" (
	"id" text PRIMARY KEY NOT NULL,
	"device_code" text NOT NULL,
	"name" text NOT NULL,
	"nickname" text NOT NULL,
	"birth_year" integer NOT NULL,
	"birthplace" text NOT NULL,
	"schools" jsonb NOT NULL,
	"occupation" text NOT NULL,
	"languages" jsonb NOT NULL,
	"interests" jsonb NOT NULL,
	"sensitive_topics" jsonb NOT NULL,
	"buffer_minutes" integer DEFAULT 10 NOT NULL,
	"walk_pace_factor" double precision DEFAULT 1.3 NOT NULL,
	"location_retention_days" integer DEFAULT 30 NOT NULL,
	"pin_hash" text NOT NULL,
	"pin_fails" integer DEFAULT 0 NOT NULL,
	"pin_locked_until" timestamp with time zone,
	CONSTRAINT "elders_device_code_unique" UNIQUE("device_code")
);
--> statement-breakpoint
CREATE TABLE "family_members" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"name" text NOT NULL,
	"relation" text NOT NULL,
	"phone" text NOT NULL,
	"email" text NOT NULL,
	"line_user_id" text NOT NULL,
	"is_caregiver" boolean NOT NULL,
	"channels" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "files" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"key" text NOT NULL,
	"mime" text NOT NULL,
	"size" integer NOT NULL,
	"sha256" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "health_self_reports" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"photo_id" text,
	"activity" text NOT NULL,
	"feeling" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "interaction_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"type" text NOT NULL,
	"detail" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "location_points" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"trip_id" text NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"accuracy" double precision NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "maps_cache" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "maps_usage" (
	"id" text PRIMARY KEY NOT NULL,
	"date" date NOT NULL,
	"sku" text NOT NULL,
	"cost_usd" double precision NOT NULL
);
--> statement-breakpoint
CREATE TABLE "materials" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"file_id" text NOT NULL,
	"media" text NOT NULL,
	"title" text NOT NULL,
	"category" text NOT NULL,
	"era" text NOT NULL,
	"place" text NOT NULL,
	"people" text NOT NULL,
	"source" text NOT NULL,
	"story" text NOT NULL,
	"paired_now_id" text,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "meal_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"occurrence_id" text,
	"title" text NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "medication_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"occurrence_id" text,
	"title" text NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mood_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"mood" text NOT NULL,
	"note" text NOT NULL,
	"reply" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"member_id" text,
	"recipient" text NOT NULL,
	"channel" text NOT NULL,
	"severity" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"ref_type" text NOT NULL,
	"ref_id" text,
	"status" text NOT NULL,
	"simulated" boolean NOT NULL,
	"error" text,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reminder_occurrences" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"kind" text NOT NULL,
	"ref_id" text,
	"title" text NOT NULL,
	"speech" text NOT NULL,
	"lines" jsonb NOT NULL,
	"needs_response" boolean NOT NULL,
	"priority" integer NOT NULL,
	"status" text NOT NULL,
	"scheduled_for" timestamp with time zone NOT NULL,
	"fired_at" timestamp with time zone,
	"responded_at" timestamp with time zone,
	"transcript" text DEFAULT '' NOT NULL,
	"via" text
);
--> statement-breakpoint
CREATE TABLE "photo_records" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"file_id" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "places" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"address" text NOT NULL,
	"google_place_id" text,
	"lat" double precision,
	"lng" double precision,
	"geocoded_at" timestamp with time zone,
	"mode" text NOT NULL,
	"estimated_minutes" integer,
	"directions" jsonb NOT NULL,
	"note" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "playlists" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"name" text NOT NULL,
	"song_ids" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reminders" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"time" text NOT NULL,
	"weekdays" jsonb NOT NULL,
	"detail" text NOT NULL,
	"prep_minutes" integer NOT NULL,
	"enabled" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "route_plans" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"event_id" text NOT NULL,
	"date" date NOT NULL,
	"destination_name" text NOT NULL,
	"destination" jsonb,
	"address" text NOT NULL,
	"mode" text NOT NULL,
	"event_at" timestamp with time zone,
	"minutes" integer NOT NULL,
	"buffer_minutes" integer NOT NULL,
	"source" text NOT NULL,
	"depart_at" timestamp with time zone,
	"summary" text NOT NULL,
	"steps" jsonb NOT NULL,
	"path" jsonb NOT NULL,
	"warnings" jsonb NOT NULL,
	"cached_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"elder_id" text NOT NULL,
	"user_id" text,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "songs" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"title" text NOT NULL,
	"artist" text NOT NULL,
	"language" text NOT NULL,
	"decade" integer NOT NULL,
	"category" text NOT NULL,
	"favorite" boolean DEFAULT false NOT NULL,
	"file_id" text,
	"play_count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sos_events" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"kind" text NOT NULL,
	"position" jsonb,
	"trip_id" text,
	"detail" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "system_state" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trip_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"trip_id" text NOT NULL,
	"type" text NOT NULL,
	"detail" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trips" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"event_id" text,
	"place_id" text,
	"destination_name" text NOT NULL,
	"destination" jsonb,
	"address" text NOT NULL,
	"mode" text NOT NULL,
	"status" text NOT NULL,
	"steps" jsonb NOT NULL,
	"path" jsonb NOT NULL,
	"warnings" jsonb NOT NULL,
	"minutes" integer,
	"current_step" integer DEFAULT 0 NOT NULL,
	"replans" integer DEFAULT 0 NOT NULL,
	"last_replan_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"elder_id" text NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"display_name" text NOT NULL,
	"role" text NOT NULL,
	"is_legal_guardian" boolean DEFAULT false NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "visit_infos" (
	"event_id" text PRIMARY KEY NOT NULL,
	"hospital" text NOT NULL,
	"department" text NOT NULL,
	"room" text NOT NULL,
	"doctor" text NOT NULL,
	"bring" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."places"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_summaries" ADD CONSTRAINT "chat_summaries_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_summaries" ADD CONSTRAINT "chat_summaries_chat_id_chats_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."chats"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chats" ADD CONSTRAINT "chats_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_reports" ADD CONSTRAINT "daily_reports_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_logs" ADD CONSTRAINT "device_logs_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_status" ADD CONSTRAINT "device_status_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "family_members" ADD CONSTRAINT "family_members_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "health_self_reports" ADD CONSTRAINT "health_self_reports_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "health_self_reports" ADD CONSTRAINT "health_self_reports_photo_id_photo_records_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."photo_records"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interaction_logs" ADD CONSTRAINT "interaction_logs_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_points" ADD CONSTRAINT "location_points_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_points" ADD CONSTRAINT "location_points_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "materials" ADD CONSTRAINT "materials_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "materials" ADD CONSTRAINT "materials_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_logs" ADD CONSTRAINT "meal_logs_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "medication_logs" ADD CONSTRAINT "medication_logs_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mood_logs" ADD CONSTRAINT "mood_logs_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminder_occurrences" ADD CONSTRAINT "reminder_occurrences_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo_records" ADD CONSTRAINT "photo_records_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo_records" ADD CONSTRAINT "photo_records_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "places" ADD CONSTRAINT "places_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playlists" ADD CONSTRAINT "playlists_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "route_plans" ADD CONSTRAINT "route_plans_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "route_plans" ADD CONSTRAINT "route_plans_event_id_calendar_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."calendar_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "songs" ADD CONSTRAINT "songs_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "songs" ADD CONSTRAINT "songs_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sos_events" ADD CONSTRAINT "sos_events_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_logs" ADD CONSTRAINT "trip_logs_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_logs" ADD CONSTRAINT "trip_logs_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_elder_id_elders_id_fk" FOREIGN KEY ("elder_id") REFERENCES "public"."elders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_infos" ADD CONSTRAINT "visit_infos_event_id_calendar_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."calendar_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "events_elder_date" ON "calendar_events" USING btree ("elder_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "daily_report_day" ON "daily_reports" USING btree ("elder_id","date");--> statement-breakpoint
CREATE INDEX "location_trip" ON "location_points" USING btree ("trip_id","created_at");--> statement-breakpoint
CREATE INDEX "maps_usage_date" ON "maps_usage" USING btree ("date");--> statement-breakpoint
CREATE INDEX "notifications_ref" ON "notifications" USING btree ("ref_type","ref_id");--> statement-breakpoint
CREATE UNIQUE INDEX "occurrence_dedupe" ON "reminder_occurrences" USING btree ("elder_id","dedupe_key");--> statement-breakpoint
CREATE INDEX "occurrence_status" ON "reminder_occurrences" USING btree ("elder_id","status");--> statement-breakpoint
CREATE INDEX "places_elder" ON "places" USING btree ("elder_id");--> statement-breakpoint
CREATE UNIQUE INDEX "route_plan_event" ON "route_plans" USING btree ("event_id");