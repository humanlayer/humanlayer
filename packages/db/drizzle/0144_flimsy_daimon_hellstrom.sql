ALTER TABLE "artifacts" ADD COLUMN "deleted_at" bigint;--> statement-breakpoint
ALTER TABLE "artifacts" ADD COLUMN "deleted_by" text;--> statement-breakpoint
ALTER TABLE "artifacts" ADD COLUMN "trash_batch_id" uuid;