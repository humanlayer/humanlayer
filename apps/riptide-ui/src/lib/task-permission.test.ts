import { expect, test } from 'vitest'

import { taskPermission } from './task-permission'

test('the owner can edit, and anyone else gets the higher of their own level and their organization level', () => {
	const task = { id: 'task', resource_owner_user_id: 'owner' }
	const org = (permission_level: string, task_id = 'task') => ({ task_id, permission_level })
	const user = (permission_level: string, subject_user_id = 'you') => ({
		task_id: 'task',
		subject_user_id,
		permission_level,
	})
	expect(taskPermission(task, 'owner', [], [])).toBe('edit')
	expect(taskPermission(task, 'you', [org('read')], [])).toBe('read')
	expect(taskPermission(task, 'you', [org('read')], [user('edit')])).toBe('edit')
	expect(taskPermission(task, 'you', [org('edit', 'other')], [user('edit', 'someone')])).toBeNull()
})
