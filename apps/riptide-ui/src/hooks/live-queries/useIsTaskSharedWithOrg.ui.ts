import { eq } from '@tanstack/db'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

// `useIsTaskSharedWithOrg(taskId)` as a live-query Stream (Model field: `opaque<LiveQueryRead<...>>()`, initial
// `noLiveQueryRead()`); the hook's result is `(read.data?.length ?? 0) > 0`:
//   Subscription.make('taskOrgAcls', [taskId], ([taskId]) =>
//     isTaskSharedWithOrgStream(taskId).pipe(Stream.map((read) => Message.ChangedAcls({ read }))))
export const isTaskSharedWithOrgStream = (taskId: string) =>
	syncLiveQueryStream((q, { taskOrganizationAclsCollection }) =>
		q.from({ acls: taskOrganizationAclsCollection }).where(({ acls }) => eq(acls.task_id, taskId)),
	)
