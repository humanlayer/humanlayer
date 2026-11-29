import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'

import { normalizeBillingRedirectSearch } from '@/domains/billing/redirect'

import { BillingSettingsRoute as BillingSettingsRouteUi } from './billing.ui'

export const Route = createFileRoute('/settings/billing')({
	component: BillingSettingsRoute,
	validateSearch: normalizeBillingRedirectSearch,
})

function BillingSettingsRoute() {
	return <Island component={BillingSettingsRouteUi} props={{}} />
}
