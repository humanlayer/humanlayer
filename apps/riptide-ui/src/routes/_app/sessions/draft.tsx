import { permissionsModeSchema } from '@humanlayer/db/tables/sessions'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'
import z from 'zod/v4'

import { DraftRoute as DraftRouteUi } from './draft.ui'

// Search params schema for draft editing
const DraftSearchSchema = z.object({
	draftId: z.string().uuid().optional(),
	taskId: z.string().uuid().optional(),
	// New fields for next step pre-population
	prompt: z.string().optional(),
	slashCommand: z.string().optional(),
	title: z.string().optional(),
	workingDirectory: z.string().optional(),
	permissionsMode: permissionsModeSchema.optional(),
	model: z
		.string()
		.min(1)
		.max(100)
		.describe('A model id the host runtime accepts; the daemon rejects unknown ids at launch')
		.optional(),
	updateTaskDir: z.boolean().optional(),
	diffCommentDeliveryMode: z.enum(['send', 'send-and-resolve']).optional(),
	diffCommentRootIds: z.array(z.uuid()).optional(),
})

export const Route = createFileRoute('/_app/sessions/draft')({
	component: RouteComponent,
	validateSearch: DraftSearchSchema,
})

// Wrapper component that fetches draft data and renders the form with a key
function RouteComponent() {
	const search = Route.useSearch()
	return <Island component={DraftRouteUi} props={search} />
}
