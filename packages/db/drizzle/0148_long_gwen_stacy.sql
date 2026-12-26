CREATE TABLE "session_run_claims" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"attempt_id" uuid NOT NULL,
	"num_events" integer NOT NULL,
	"request_status" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "session_run_claims" ADD CONSTRAINT "session_run_claims_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;