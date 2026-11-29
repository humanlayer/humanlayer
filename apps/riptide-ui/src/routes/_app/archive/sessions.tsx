import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'

import { ArchivedSessionsRoute as ArchivedSessionsRouteUi } from './sessions.ui'

export const Route = createFileRoute('/_app/archive/sessions')({
	component: ArchivedSessionsRoute,
})

/** The minimalist layout keeps its archive in settings. */
function ArchivedSessionsRoute() {
	return <Island component={ArchivedSessionsRouteUi} props={{}} />
}
