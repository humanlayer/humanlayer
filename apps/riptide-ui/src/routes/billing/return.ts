import { createFileRoute } from '@tanstack/react-router'

import { normalizeBillingRedirectSearch } from '@/domains/billing/redirect'

export const Route = createFileRoute('/billing/return')({
	validateSearch: normalizeBillingRedirectSearch,
})
