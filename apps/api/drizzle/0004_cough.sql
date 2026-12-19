ALTER TABLE "chats" ADD COLUMN "coughs" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "chats" ADD COLUMN "chokes" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "chats" ADD COLUMN "cough_no_answer" integer DEFAULT 0 NOT NULL;