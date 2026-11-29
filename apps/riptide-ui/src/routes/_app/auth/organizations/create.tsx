import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'

import { OrganizationCreatePage } from './create.ui'

export const Route = createFileRoute('/_app/auth/organizations/create')({
	component: OrganizationCreatePageRoute,
})

function OrganizationCreatePageRoute() {
	return <Island component={OrganizationCreatePage} props={{}} />
}
