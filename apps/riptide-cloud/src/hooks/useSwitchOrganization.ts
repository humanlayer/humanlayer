import { readBridge } from '@humanlayer/ui/runtime/bridge'
import type { useAuth } from '@workos-inc/authkit-react'
import { Data, Effect } from 'effect'

import { AuthBridge } from '@/app/bridge-keys'
import { readQueryClient } from '@/app/query'

export class SwitchOrganizationError extends Data.TaggedError('SwitchOrganizationError')<{
	readonly cause: unknown
}> {}

type SwitchToOrganizationArgs = Parameters<ReturnType<typeof useAuth>['switchToOrganization']>

// `useSwitchOrganization()(...args)` for a Command body. oRPC query keys don't include the organization (it comes from
// the auth token), so the cache is reset once the switch completes; the reset is fire-and-forget so switching stays snappy.
export const switchOrganization = (...args: SwitchToOrganizationArgs): Effect.Effect<void, SwitchOrganizationError> =>
	Effect.tryPromise({
		try: () => readBridge(AuthBridge).switchToOrganization(...args),
		catch: (cause) => new SwitchOrganizationError({ cause }),
	}).pipe(
		Effect.andThen(
			Effect.sync(() => {
				void readQueryClient().resetQueries()
			}),
		),
	)
