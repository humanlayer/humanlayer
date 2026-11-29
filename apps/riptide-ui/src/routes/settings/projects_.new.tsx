import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'
import z from 'zod/v4'

import { ProjectCreateRoute as ProjectCreateRouteUi } from './projects_.new.ui'

const projectCreateSearchSchema = z.object({ onboarding: z.boolean().optional() })

export const Route = createFileRoute('/settings/projects_/new')({
	validateSearch: projectCreateSearchSchema,
	component: ProjectCreateRoute,
})

function ProjectCreateRoute() {
	const { onboarding } = Route.useSearch()
	return <Island component={ProjectCreateRouteUi} props={{ onboarding }} />
}
