import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'

import { ArchivedTasksRoute as ArchivedTasksRouteUi } from './tasks.ui'

export const Route = createFileRoute('/_app/archive/tasks')({
	component: ArchivedTasksRoute,
})

/** The minimalist layout keeps its archive in settings. */
function ArchivedTasksRoute() {
	return <Island component={ArchivedTasksRouteUi} props={{}} />
}
