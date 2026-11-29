import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'

import { GitSettingsRoute as GitSettingsRouteUi } from './git.ui'

export const Route = createFileRoute('/settings/git')({
	component: GitSettingsRoute,
})

function GitSettingsRoute() {
	return <Island component={GitSettingsRouteUi} props={{}} />
}
