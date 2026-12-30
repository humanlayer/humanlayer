import type { AclPermissionLevel } from '@humanlayer/db/tables/task-user-acl'

const PERMISSION_RANK: Record<AclPermissionLevel, number> = { read: 1, comment: 2, edit: 3 }

/** A synced row, whose level is only known to be a string. */
type Acl = { task_id: string; permission_level: string }

/**
 * What a person may do in a task, or null if they can't open it: an owner edits, and anyone else has the
 * higher of what the task gives them and what it gives their organization. The lists may hold other tasks' rows.
 */
export function taskPermission(
	task: { id: string; resource_owner_user_id: string } | undefined,
	userId: string | undefined,
	organizationAcls: readonly Acl[],
	userAcls: readonly (Acl & { subject_user_id: string })[],
): AclPermissionLevel | null {
	if (!task) return null
	if (userId && task.resource_owner_user_id === userId) return 'edit'
	const levels = [
		organizationAcls.find((acl) => acl.task_id === task.id),
		userAcls.find((acl) => acl.task_id === task.id && acl.subject_user_id === userId),
	].flatMap((acl) => (acl ? [acl.permission_level as AclPermissionLevel] : []))
	return levels.sort((a, b) => PERMISSION_RANK[b] - PERMISSION_RANK[a])[0] ?? null
}
