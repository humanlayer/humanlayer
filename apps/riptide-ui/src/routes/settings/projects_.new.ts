import { createFileRoute } from '@tanstack/react-router'
import z from 'zod/v4'

const projectCreateSearchSchema = z.object({ onboarding: z.boolean().optional() })

export const Route = createFileRoute('/settings/projects_/new')({
	validateSearch: projectCreateSearchSchema,
})
