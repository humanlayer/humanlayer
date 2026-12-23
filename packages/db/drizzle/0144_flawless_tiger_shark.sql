CREATE TABLE "shared_folders" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"name" text NOT NULL,
	"source_task_id" uuid NOT NULL,
	"source_path" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" bigint DEFAULT (extract(epoch from now()) * 1000)::bigint NOT NULL,
	CONSTRAINT "shared_folders_org_task_name_unique" UNIQUE("organization_id","task_id","name")
);
--> statement-breakpoint
ALTER TABLE "artifact_versions" ADD COLUMN "file_name" text;--> statement-breakpoint
ALTER TABLE "artifact_versions" ADD COLUMN "storage_type" text;--> statement-breakpoint
ALTER TABLE "artifact_versions" ADD COLUMN "s3_key" text;--> statement-breakpoint
ALTER TABLE "artifact_versions" ADD COLUMN "content_type" text;--> statement-breakpoint
ALTER TABLE "artifact_versions" ADD COLUMN "file_size_bytes" bigint;--> statement-breakpoint
ALTER TABLE "artifacts" ADD COLUMN "former_names" text[];--> statement-breakpoint
ALTER TABLE "shared_folders" ADD CONSTRAINT "shared_folders_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_folders" ADD CONSTRAINT "shared_folders_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_folders" ADD CONSTRAINT "shared_folders_source_task_id_tasks_id_fk" FOREIGN KEY ("source_task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shared_folders_source_task_id_idx" ON "shared_folders" USING btree ("source_task_id");