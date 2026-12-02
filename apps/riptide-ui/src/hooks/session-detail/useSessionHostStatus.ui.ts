import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { readApi } from '@/effect-ui/query.ui'
import { getSessionHostRegistrationIdentity } from '@/lib/session-host-identity'
import { deriveSessionHostView } from '@/lib/session-host-state'
import type { SessionStatusHost } from '@/lib/session-status-label'

import { hostUsageLimitsStream } from '../live-queries/use-host-usage-limits.ui'
import type { SessionHostSnapshot } from '../live-queries/use-session-host-state.ui'
import { sessionHostStateStream } from '../live-queries/use-session-host-state.ui'
import { useSettingsStore } from '../stores/settingsStore'
import type { UseLaunchDaemonOptions } from '../use-launch-daemon.ui'
import type { SessionDetailSession } from './useSessionDetailData.ui'

// `useSessionHostStatus(session)` as three Subscriptions, one pure function and one options builder. The owner's
// Model holds `snapshot: opaque<SessionHostSnapshot>()`, `usageLimits`, `auth` (`opaque<SessionHostAuth>()`),
// `localDaemonEnabled: boolean` (`localDaemonEnabledStream`, `../use-launch-daemon.ui`), `launchModalOpen: boolean`
// (the hook's `useState`) and the launch state of `useLaunchDaemon` (`../use-launch-daemon.ui`).
//   Subscription.make('session-host', [host_id, organization_id, created_by], ([host_id, organization_id, created_by]) =>
//     sessionHostStateStream({ host_id, organization_id, created_by }).pipe(Stream.map(ChangedHost)))
//   Subscription.make('session-host-usage-limits', [hostId, organizationId, userId, coding_agent], ...
//     sessionHostUsageLimitsStream(session).pipe(Stream.map(ChangedUsageLimits)))
//   Subscription.make('session-host-auth', sessionHostAuthStream().pipe(Stream.map(ChangedAuth)))
// `sessionHostStatus(...)` is the hook's return value (minus `usageLimits`, `launchDaemon`, `launchModalOpen`, which
// are the Model's own fields). `launchDaemonOptions(auth)` is the hook's argument to `useLaunchDaemon`; pass it to
// `canLaunchDaemon` / `launchDaemon` when the user asks to launch.

export const sessionHostSnapshotStream = sessionHostStateStream

// `useHostUsageLimits(getSessionHostRegistrationIdentity(session), session?.coding_agent)`.
export const sessionHostUsageLimitsStream = (session: SessionDetailSession | undefined) =>
	hostUsageLimitsStream(getSessionHostRegistrationIdentity(session), session?.coding_agent)

// What the hook read from `useAuth()`.
export interface SessionHostAuth {
	readonly userId: string | null
	readonly organizationId: string | null
}

export const sessionHostAuthStream = (): Stream.Stream<SessionHostAuth> =>
	bridgeStream(AuthBridge).pipe(
		Stream.map(
			(auth): SessionHostAuth => ({ userId: auth.user?.id ?? null, organizationId: auth.organizationId ?? null }),
		),
		Stream.changesWith(
			(left, right) => left.userId === right.userId && left.organizationId === right.organizationId,
		),
	)

export const sessionHostStatus = (input: {
	readonly snapshot: SessionHostSnapshot
	readonly localDaemonEnabled: boolean
}) => {
	const { state: hostState, isLocal: isColocated, hostLabel, shortHostId } = input.snapshot
	const { isHostOffline, isHostStarting, isHostUpdating, canLaunchLocalDaemon } = deriveSessionHostView(
		hostState,
		isColocated,
	)
	const statusHost: SessionStatusHost | null =
		hostState && hostLabel ? { state: hostState, hostLabel, isLocal: isColocated } : null
	const hostDisplayName =
		hostLabel && shortHostId && hostLabel !== shortHostId ? `${hostLabel} (${shortHostId})` : shortHostId
	return {
		isColocated,
		isHostOffline,
		isHostStarting,
		isHostUpdating,
		canLaunchLocalDaemon: canLaunchLocalDaemon && input.localDaemonEnabled,
		hostDisplayName,
		statusHost,
	}
}

// The options the hook gave `useLaunchDaemon`. Reads the sync mode and the API client when called.
export const launchDaemonOptions = (auth: SessionHostAuth): UseLaunchDaemonOptions => ({
	syncMode: useSettingsStore.getState().syncForceMode,
	tokenFactory: (hostId) => readApi().client.auth.daemon.token.create({ hostId }),
	userId: auth.userId,
	organizationId: auth.organizationId,
})
