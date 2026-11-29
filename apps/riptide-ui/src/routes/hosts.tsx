import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'

import { HostsPage } from './hosts.ui'

export const Route = createFileRoute('/hosts')({
	component: RouteComponent,
})

function RouteComponent() {
	return <Island component={HostsPage} props={{}} />
}
