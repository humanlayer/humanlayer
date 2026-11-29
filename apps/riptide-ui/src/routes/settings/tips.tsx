import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'

import { TipsSettingsRoute as TipsSettingsRouteUi } from './tips.ui'

export const Route = createFileRoute('/settings/tips')({
	component: TipsSettingsRoute,
})

function TipsSettingsRoute() {
	return <Island component={TipsSettingsRouteUi} props={{}} />
}
