import { RIPTIDE_CLIENTS } from '@humanlayer/riptide-api-contract/types/client'
import { createFileRoute } from '@tanstack/react-router'
import z from 'zod/v4'

import type { ConnectResultProvider } from '@/components/ConnectResultView.ui'

const CONNECT_PROVIDERS = ['linear', 'jira'] as const
const CONNECT_STATUSES = ['connected', 'access_denied', 'auth_failed', 'invalid_link', 'unavailable'] as const

/**
 * Everything defaults rather than fails. This screen is the terminal state of an OAuth round
 * trip — a validation error here would strand the user exactly the way the old spinner did.
 * Unknown status falls back to `unavailable` and unknown client to `cloud`, following the
 * billing checkout-completion parse.
 */
const connectSearchSchema = z.object({
	status: z.enum(CONNECT_STATUSES).catch('unavailable'),
	client: z.enum(RIPTIDE_CLIENTS).catch('cloud'),
})

export const Route = createFileRoute('/connect/$provider')({
	validateSearch: connectSearchSchema,
})

export function isConnectProvider(value: string): value is ConnectResultProvider {
	return (CONNECT_PROVIDERS as readonly string[]).includes(value)
}
