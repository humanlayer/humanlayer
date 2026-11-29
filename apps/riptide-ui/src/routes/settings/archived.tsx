import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'

import { ArchivedSettingsRoute as ArchivedSettingsRouteUi } from './archived.ui'

export const Route = createFileRoute('/settings/archived')({
	component: ArchivedSettingsRoute,
})

function ArchivedSettingsRoute() {
	return <Island component={ArchivedSettingsRouteUi} props={{}} />
}
