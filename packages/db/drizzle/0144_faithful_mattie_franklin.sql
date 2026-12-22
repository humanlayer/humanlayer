ALTER TABLE "artifact_versions" ADD COLUMN "file_name" text;--> statement-breakpoint
ALTER TABLE "artifact_versions" ADD COLUMN "storage_type" text;--> statement-breakpoint
ALTER TABLE "artifact_versions" ADD COLUMN "s3_key" text;--> statement-breakpoint
ALTER TABLE "artifact_versions" ADD COLUMN "content_type" text;--> statement-breakpoint
ALTER TABLE "artifact_versions" ADD COLUMN "file_size_bytes" bigint;--> statement-breakpoint
ALTER TABLE "artifacts" ADD COLUMN "former_names" text[];