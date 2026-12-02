import { eq } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { daemonSupports } from '@/lib/daemon-version'

export interface SessionHostRepositoryReporting {
	/** `unknown` while the session or its host row has not synced: never a reason to explain anything. */
	readonly state: 'unknown' | 'reports' | 'cannot_report'
	readonly hostName: string | null
}

const UNKNOWN: SessionHostRepositoryReporting = { state: 'unknown', hostName: null }

const sameReporting = (left: SessionHostRepositoryReporting, right: SessionHostRepositoryReporting): boolean =>
	left.state === right.state && left.hostName === right.hostName

// `useSessionHostRepositoryReporting(sessionId)` as a Stream of its value (schema: `opaque<SessionHostRepositoryReporting>()`,
// initial `{ state: 'unknown', hostName: null }`). Key the Subscription on the id:
//   Subscription.make('host-reporting', [sessionId], ([sessionId]) =>
//     sessionHostRepositoryReportingStream(sessionId).pipe(Stream.map(ChangedHostReporting)))
export const sessionHostRepositoryReportingStream = (
	sessionId: string | null,
): Stream.Stream<SessionHostRepositoryReporting> =>
	syncLiveQueryStream((q, { sessionsCollection }) =>
		sessionId
			? q.from({ sessions: sessionsCollection }).where(({ sessions }) => eq(sessions.id, sessionId))
			: undefined,
	).pipe(
		Stream.map((read) => read.data?.[0]?.host_id ?? null),
		Stream.changes,
		Stream.switchMap((hostId) =>
			syncLiveQueryStream((q, { onlineHostsCollection }) =>
				hostId
					? q
							.from({ hosts: onlineHostsCollection })
							.where(({ hosts }) => eq(hosts.host_id, hostId))
							.select(({ hosts }) => ({
								host_name: hosts.host_name,
								daemon_version: hosts.daemon_version,
								distribution: hosts.distribution,
								capabilities: hosts.capabilities,
							}))
					: undefined,
			),
		),
		Stream.map((read): SessionHostRepositoryReporting => {
			const host = read.data?.[0]
			if (!host) {
				return UNKNOWN
			}
			return {
				state: daemonSupports(host, 'reportsRepositories') === 'unsupported' ? 'cannot_report' : 'reports',
				hostName: host.host_name ?? null,
			}
		}),
		Stream.changesWith(sameReporting),
	)
