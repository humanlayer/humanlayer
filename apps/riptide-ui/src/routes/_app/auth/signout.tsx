import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'

import { SignoutPage } from './signout.ui'

export const Route = createFileRoute('/_app/auth/signout')({
	component: RouteComponent,
})

function RouteComponent() {
	return <Island component={SignoutPage} props={{}} />
}
