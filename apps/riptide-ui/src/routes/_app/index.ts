import { createFileRoute } from '@tanstack/react-router'
import z from 'zod/v4'

import { sessionsSearchSchema } from '@/components/sessions-page/sessionsRoute'

// `project` and `dir` preselect where the minimalist home launches, from a sidebar project's pencil.
const indexSearchSchema = sessionsSearchSchema.extend({
	project: z.string().optional(),
	dir: z.string().optional(),
	host: z.string().optional(),
})

export const Route = createFileRoute('/_app/')({
	validateSearch: indexSearchSchema,
})
