import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'

import { ExperimentsSettingsRoute as ExperimentsSettingsRouteUi } from './experiments.ui'

export const Route = createFileRoute('/settings/experiments')({
	component: ExperimentsSettingsRoute,
})

function ExperimentsSettingsRoute() {
	return <Island component={ExperimentsSettingsRouteUi} props={{}} />
}
