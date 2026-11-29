import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'
import z from 'zod/v4'

import { UsersSettingsRoute as UsersSettingsRouteUi } from './users.ui'

const UsersSettingsSearchSchema = z.object({ userId: z.string().optional() })

export const Route = createFileRoute('/settings/users')({
	component: UsersSettingsRoute,
	validateSearch: UsersSettingsSearchSchema,
})

function UsersSettingsRoute() {
	return <Island component={UsersSettingsRouteUi} props={{}} />
}
