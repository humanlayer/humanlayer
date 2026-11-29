import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

import { taskLastUsedHostQuery } from './useTaskLastUsedHost'

// `useTaskLastUsedHost(taskId, userId)` as a Stream of `{ hostId, isReady }`. Key the Subscription on [taskId, userId]:
//   Subscription.make('lastUsedHost', [taskId, userId], ([taskId, userId]) => taskLastUsedHostStream(taskId, userId).pipe(Stream.map(toMessage)))
export const taskLastUsedHostStream = (taskId: string | null, userId: string | null | undefined) =>
	syncLiveQueryStream((q, sync) => taskLastUsedHostQuery(q, sync, taskId, userId)).pipe(
		Stream.map((read) => ({ hostId: read.data?.[0]?.host_id ?? null, isReady: read.isReady })),
	)
