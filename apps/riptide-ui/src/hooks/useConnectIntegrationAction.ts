import { Effect } from 'effect'
import { toast } from 'sonner'

import { readApi } from '@/app/query'
import { openExternal } from '@/lib/url-opener'
import { isTauri } from '@/lib/utils'

export type ConnectableIntegration = 'linear' | 'jira' | 'github'

export type ConnectIntegrationOutcome = 'already-connected' | 'started' | 'failed'

export const INTEGRATION_NAMES: Record<ConnectableIntegration, string> = {
	linear: 'Linear',
	jira: 'Jira',
	github: 'GitHub',
}

// `useConnectIntegrationAction()`'s returned function, for a Command body: starts the OAuth/install flow for a ticket
// integration. Linear and Jira first re-check the server settings so a stale local store does not restart OAuth for an
// already connected provider. It never fails: a failure toasts and answers `'failed'`.
export const connectIntegration = (provider: ConnectableIntegration): Effect.Effect<ConnectIntegrationOutcome> =>
	Effect.suspend(() => {
		const { client } = readApi()
		return Effect.tryPromise(async (): Promise<ConnectIntegrationOutcome> => {
			if (provider === 'linear' || provider === 'jira') {
				const latest = await client.auth.user.settings.get({}, { context: { silent: true } })
				const needsReauth =
					provider === 'linear' ? latest.linearNeedsReauth === true : latest.jiraNeedsReauth === true
				if (latest.effective[`${provider}Enabled`] && !needsReauth) return 'already-connected'
			}
			const returnClient = isTauri() ? 'native' : 'ui'
			const { url } =
				provider === 'linear'
					? await client.integrations.linear.createInstallUrl({ client: returnClient })
					: provider === 'jira'
						? await client.integrations.jira.createInstallUrl({ client: returnClient })
						: await client.integrations.github.createInstallUrl({})
			await openExternal(url)
			return 'started'
		}).pipe(
			Effect.catch(() =>
				Effect.sync((): ConnectIntegrationOutcome => {
					toast.error(
						`Unable to start the ${INTEGRATION_NAMES[provider]} connection. Open settings to try again.`,
					)
					return 'failed'
				}),
			),
		)
	})
