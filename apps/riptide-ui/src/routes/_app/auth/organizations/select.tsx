import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'

import { OrganizationSelectPage } from './select.ui'

export const Route = createFileRoute('/_app/auth/organizations/select')({
	component: OrganizationSelectRoute,
})

function OrganizationSelectRoute() {
	return <Island component={OrganizationSelectPage} props={{}} />
}
