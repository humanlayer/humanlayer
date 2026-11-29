import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'

import { CallbackPage } from './callback.ui'

export const Route = createFileRoute('/callback')({
	component: RouteComponent,
})

function RouteComponent() {
	return <Island component={CallbackPage} props={{}} />
}
