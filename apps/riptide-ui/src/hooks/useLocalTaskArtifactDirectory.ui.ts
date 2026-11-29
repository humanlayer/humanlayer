import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { and, eq } from '@tanstack/db'
import { Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

import { localHostIdStream } from './use-colocated.ui'

// `useLocalTaskArtifactDirectory(taskId)` as a Stream of its value: the working directory of the signed-in user's
// latest session on this task and this machine's host, or null. It reads the user and the local host id itself.
//   Subscription.make('artifactDirectory', [taskId], ([taskId]) =>
//     localTaskArtifactDirectoryStream(taskId).pipe(Stream.map((directory) => Message.ChangedDirectory({ directory }))))
export const localTaskArtifactDirectoryStream = (taskId: string): Stream.Stream<string | null> => {
	const userId = bridgeStream(AuthBridge).pipe(
		Stream.map((auth) => auth.user?.id ?? null),
		Stream.changes,
	)
	return Stream.zipLatestAll(userId, localHostIdStream()).pipe(
		Stream.switchMap(([userId, localHostId]) =>
			syncLiveQueryStream((q, { sessionsCollection }) => {
				if (!userId || !localHostId) {
					return undefined
				}
				return q
					.from({ sessions: sessionsCollection })
					.where(({ sessions }) =>
						and(
							eq(sessions.task_id, taskId),
							eq(sessions.created_by, userId),
							eq(sessions.host_id, localHostId),
						),
					)
					.orderBy(({ sessions }) => sessions.last_activity_at, 'desc')
					.limit(1)
			}),
		),
		Stream.map((read) => read.data?.[0]?.working_directory ?? null),
		Stream.changes,
	)
}
