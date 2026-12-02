import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { eq } from '@tanstack/db'
import { Stream } from 'effect'

import type { TaskOrganizationAclsCollection } from '@/collections/electric/task-organization-acls'
import type { TaskUserAclsCollection } from '@/collections/electric/task-user-acls'
import type { QueryTaskOrganizationAclsCollection } from '@/collections/query/task-organization-acls'
import type { QueryTaskUserAclsCollection } from '@/collections/query/task-user-acls'
import { SyncBridge } from '@/effect-ui/bridge-keys'
import { liveQueryStream } from '@/effect-ui/live-query.ui'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'

export type AclPermissionLevel = 'read' | 'edit' | 'comment'

const PERMISSION_RANK: Record<AclPermissionLevel, number> = {
	read: 1,
	comment: 2,
	edit: 3,
}

export function maxPermission(a: AclPermissionLevel | null, b: AclPermissionLevel | null): AclPermissionLevel | null {
	if (!a) return b
	if (!b) return a
	return PERMISSION_RANK[a] >= PERMISSION_RANK[b] ? a : b
}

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

const samePermissions = (left: TaskPermissions, right: TaskPermissions): boolean =>
	left.isOwner === right.isOwner &&
	left.canEditTask === right.canEditTask &&
	left.canCreateSession === right.canCreateSession &&
	left.canRead === right.canRead &&
	left.effectivePermission === right.effectivePermission

// `useTaskPermissions(task, userId, ...)` whole, over the sync context's ACL collections: the permissions now and after each
// change. Key the Subscription on `task?.id`, `task?.resource_owner_user_id` and `userId`; with no sync context it reads as no ACLs.
//   Subscription.make('permissions', [task.id, task.resource_owner_user_id, userId ?? null], ([id, ownerId, userId]) =>
//     taskPermissionsStream({ id, resource_owner_user_id: ownerId }, userId ?? undefined).pipe(Stream.map(Changed)))
export const taskPermissionsStream = (
	task: TaskLike | undefined,
	userId: string | undefined,
): Stream.Stream<TaskPermissions> =>
	bridgeStream(SyncBridge).pipe(
		Stream.switchMap(
			(sync): Stream.Stream<TaskPermissions> =>
				sync === null
					? Stream.make(taskPermissionsOf(task, userId, undefined, undefined))
					: Stream.zipLatestWith(
							taskOrgAclsStream(sync.taskOrganizationAclsCollection, task?.id),
							taskUserAclsStream(sync.taskUserAclsCollection, task?.id, userId),
							(orgAcls, userAcls) => taskPermissionsOf(task, userId, orgAcls.data, userAcls.data),
						),
		),
		Stream.changesWith(samePermissions),
	)

// The same, for the signed-in user (`useBrowserAuth().user?.id`), with that id beside it. Key the Subscription on the task's
// `id` and `resource_owner_user_id`.
export const signedInTaskPermissionsStream = (
	task: TaskLike | undefined,
): Stream.Stream<{ readonly userId: string | undefined; readonly permissions: TaskPermissions }> =>
	browserAuthStream().pipe(
		Stream.map((auth) => auth.user?.id),
		Stream.changes,
		Stream.switchMap((userId) =>
			taskPermissionsStream(task, userId).pipe(Stream.map((permissions) => ({ userId, permissions }))),
		),
	)
