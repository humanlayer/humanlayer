import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'

import { DiagnosticsSettingsRoute as DiagnosticsSettingsRouteUi } from './diagnostics.ui'

export const Route = createFileRoute('/settings/diagnostics')({
	component: DiagnosticsSettingsRoute,
})

function DiagnosticsSettingsRoute() {
	return <Island component={DiagnosticsSettingsRouteUi} props={{}} />
}
