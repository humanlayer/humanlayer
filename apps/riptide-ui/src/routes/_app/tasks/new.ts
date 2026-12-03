import { createFileRoute } from '@tanstack/react-router'
import z from 'zod/v4'

const newTaskSearchSchema = z.object({
	// Form prefill values
	name: z.string().optional(),
	slug: z.string().optional(),
	prompt: z.string().optional(),
	// Launch settings (passed through to session launch)
	model: z.string().optional(),
	permissionsMode: z.enum(['default', 'accept_edits', 'auto', 'bypass']).optional(),
	workflow: z.enum(['outline_only', 'prd_tdd', 'oneshot', 'freeform']).optional(),
	showWorkflow: z.boolean().optional(),
	// A suggestion for Launcher V3's initial project selection. It is resolved
	// against the readable project list before the form mounts and is never used
	// as launch authorization.
	projectId: z.uuid().optional().catch(undefined),
	// Draft editing
	draftId: z.string().optional(),
})

export const Route = createFileRoute('/_app/tasks/new')({
	validateSearch: newTaskSearchSchema,
})
