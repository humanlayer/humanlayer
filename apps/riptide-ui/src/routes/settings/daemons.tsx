import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'

import { DaemonsSettingsRoute as DaemonsSettingsRouteUi } from './daemons.ui'

export const Route = createFileRoute('/settings/daemons')({
	component: DaemonsSettingsRoute,
})

function DaemonsSettingsRoute() {
	return <Island component={DaemonsSettingsRouteUi} props={{}} />
}
