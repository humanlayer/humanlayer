import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'

import { SyncSettingsRoute as SyncSettingsRouteUi } from './sync.ui'

export const Route = createFileRoute('/settings/sync')({
	component: SyncSettingsRoute,
})

function SyncSettingsRoute() {
	return <Island component={SyncSettingsRouteUi} props={{}} />
}
