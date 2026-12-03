import { createFileRoute } from '@tanstack/react-router'

import { normalizeBillingRedirectSearch } from '@/domains/billing/redirect'

export const Route = createFileRoute('/settings/billing')({
	validateSearch: normalizeBillingRedirectSearch,
})
