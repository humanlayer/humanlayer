import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'

import { AccessRequestsRoute as AccessRequestsRouteUi } from './access-requests.ui'

export const Route = createFileRoute('/settings/access-requests')({ component: AccessRequestsRoute })

function AccessRequestsRoute() {
	return <Island component={AccessRequestsRouteUi} props={{}} />
}
