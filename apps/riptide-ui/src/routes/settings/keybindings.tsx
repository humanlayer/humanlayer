import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'

import { KeybindingsSettingsRoute as KeybindingsSettingsRouteUi } from './keybindings.ui'

export const Route = createFileRoute('/settings/keybindings')({
	component: KeybindingsSettingsRoute,
})

function KeybindingsSettingsRoute() {
	return <Island component={KeybindingsSettingsRouteUi} props={{}} />
}
