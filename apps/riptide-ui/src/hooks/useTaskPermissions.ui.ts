import { eq } from '@tanstack/db'

import type { TaskOrganizationAclsCollection } from '@/collections/electric/task-organization-acls'
import type { TaskUserAclsCollection } from '@/collections/electric/task-user-acls'
import type { QueryTaskOrganizationAclsCollection } from '@/collections/query/task-organization-acls'
import type { QueryTaskUserAclsCollection } from '@/collections/query/task-user-acls'
import { liveQueryStream } from '@/effect-ui/live-query.ui'

import { type AclPermissionLevel, maxPermission } from './useTaskPermissions'

// `useTaskPermissions` as two live-query Streams and a pure step. Hold each read in the Model
// (`opaque<LiveQueryRead<...>>()`, initial `noLiveQueryRead()`), then compute with `taskPermissionsOf` in `view`:
//   Subscription.make('taskOrgAcls', [taskId], ([taskId]) =>
//     taskOrgAclsStream(taskOrgAclsCollection, taskId).pipe(Stream.map((read) => Message.ChangedOrgAcls({ read }))))
//   Subscription.make('taskUserAcls', [taskId, userId], ([taskId, userId]) =>
//     taskUserAclsStream(taskUserAclsCollection, taskId, userId).pipe(Stream.map((read) => Message.ChangedUserAcls({ read }))))
// A Subscription captures the collection when it starts: re-key on anything that swaps it.
export const taskOrgAclsStream = (
	collection: TaskOrganizationAclsCollection | QueryTaskOrganizationAclsCollection,
	taskId: string | undefined,
) =>
	liveQueryStream((q) => {
		if (!taskId) return undefined
		return q.from({ acls: collection }).where(({ acls }) => eq(acls.task_id, taskId))
	})

export const taskUserAclsStream = (
	collection: TaskUserAclsCollection | QueryTaskUserAclsCollection,
	taskId: string | undefined,
	userId: string | undefined,
) =>
	liveQueryStream((q) => {
		if (!taskId || !userId) return undefined
		return q.from({ acls: collection }).where(({ acls }) => eq(acls.task_id, taskId))
	})

interface TaskLike {
	id: string
	resource_owner_user_id: string
}

interface AclRow {
	permission_level: string
	subject_user_id?: string
}

export interface TaskPermissions {
	isOwner: boolean
	canEditTask: boolean
	canCreateSession: boolean
	canRead: boolean
	effectivePermission: AclPermissionLevel | null
}

// The hook's `useMemo` body: what the reads mean for this task and user.
export const taskPermissionsOf = (
	task: TaskLike | undefined,
	userId: string | undefined,
	orgAcls: ReadonlyArray<AclRow> | undefined,
	userAcls: ReadonlyArray<AclRow> | undefined,
): TaskPermissions => {
	const isOwner = !!task && !!userId && task.resource_owner_user_id === userId

	if (isOwner) {
		return { isOwner: true, canEditTask: true, canCreateSession: true, canRead: true, effectivePermission: 'edit' }
	}

	// SAFETY: the column holds one of the ACL levels.
	const userAclPerm =
		(userAcls?.find((a) => a.subject_user_id === userId)?.permission_level as AclPermissionLevel | undefined) ??
		null
	// SAFETY: as above.
	const orgAclPerm = (orgAcls?.[0]?.permission_level as AclPermissionLevel | undefined) ?? null
	const effectivePermission = maxPermission(userAclPerm, orgAclPerm)

	return {
		isOwner: false,
		canEditTask: effectivePermission === 'edit',
		canCreateSession: effectivePermission === 'edit',
		canRead: !!effectivePermission,
		effectivePermission,
	}
}
