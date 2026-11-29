import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'

import { SigninPage } from './signin.ui'

export const Route = createFileRoute('/_app/auth/signin')({
	validateSearch: (
		search,
	): {
		context?: string
		organizationId?: string
	} => ({
		context: typeof search.context === 'string' ? search.context : undefined,
		organizationId: typeof search.organizationId === 'string' ? search.organizationId : undefined,
	}),
	component: SigninRoute,
})

function SigninRoute() {
	const { context, organizationId } = Route.useSearch()
	return <Island component={SigninPage} props={{ context, organizationId }} />
}
