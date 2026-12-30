ALTER TABLE "calendars" ADD COLUMN IF NOT EXISTS "showResponseStatus" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "event_states" ADD COLUMN IF NOT EXISTS "responseStatus" text;--> statement-breakpoint
ALTER TABLE "source_destination_mappings" ADD COLUMN IF NOT EXISTS "showResponseStatus" boolean;