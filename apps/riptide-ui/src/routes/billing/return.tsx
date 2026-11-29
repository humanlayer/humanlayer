import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'

import { normalizeBillingRedirectSearch } from '@/domains/billing/redirect'

import { BillingReturnPage } from './return.ui'

export const Route = createFileRoute('/billing/return')({
	component: BillingReturnRoute,
	validateSearch: normalizeBillingRedirectSearch,
})

function BillingReturnRoute() {
	const search = Route.useSearch()
	return <Island component={BillingReturnPage} props={{ search }} />
}
