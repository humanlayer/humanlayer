import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { syncedRows, syncedSharedFolder } from '../../../test/helpers/synced-rows'
import { useSharedFolders, useSharedFoldersState } from './useSharedFolders'

const app = vi.hoisted(() => ({ collections: undefined as unknown }))
vi.mock('@/components/providers/SyncProvider', () => ({ useSync: () => app.collections }))
vi.mock('@/hooks/use-browser-auth', () => ({ useBrowserAuth: () => ({ user: { id: 'user' } }) }))

let cloud: ReturnType<typeof syncedSharedFolder>
beforeEach(() => {
	cloud = syncedSharedFolder()
	app.collections = cloud.collections
})

const show = (taskId = 'checkout') => renderHook(() => useSharedFolders(taskId)).result
const paths = (result: ReturnType<typeof show>) =>
	result.current[0]?.artifacts.map(({ id, file_name }) => [id, file_name]).sort()

describe('the folders that other tasks share with a task', () => {
	test('have the artifacts of that folder only, at their paths in this task', async () => {
		const folders = show()
		await waitFor(() =>
			expect(paths(folders)).toEqual([
				['colors', 'design-tokens/colors.md'],
				['logo', 'design-tokens/img/logo.png'],
			]),
		)
		expect(folders.current[0]).toMatchObject({ sourceTask: { name: 'Design system' }, isUnreadable: false })
		const logo = folders.current[0]?.artifacts.find(({ id }) => id === 'logo')
		expect(logo?.former_names).toEqual(['design-tokens/mark.png'])
		expect(logo?.sharedFrom).toMatchObject({ task_id: 'design', file_name: 'tokens/img/logo.png' })
	})

	test('follow the source: a new file, a deleted one and one that moved out', async () => {
		const folders = show()
		await waitFor(() => expect(paths(folders)).toHaveLength(2))
		act(() => {
			cloud.artifacts.put(cloud.artifact('space', 'design', 'tokens/space.md'))
			cloud.artifacts.put(cloud.artifact('colors', 'design', 'tokens/colors.md', { is_deleted: true }))
			cloud.artifacts.put(cloud.artifact('logo', 'design', 'logo.png'))
		})
		await waitFor(() => expect(paths(folders)).toEqual([['space', 'design-tokens/space.md']]))
	})

	test('have no files and no source task for someone who cannot open it', async () => {
		cloud.organizationAcls.remove('acl')
		const folders = show()
		await waitFor(() => expect(folders.current[0]?.isUnreadable).toBe(true))
		expect(folders.current[0]).toMatchObject({ name: 'design-tokens', sourceTask: null, artifacts: [] })
	})

	test('lose their files when you lose access to the source task, even if this device still has the rows', async () => {
		const folders = show()
		await waitFor(() => expect(paths(folders)).toHaveLength(2))
		act(() => cloud.organizationAcls.remove('acl'))
		await waitFor(() => expect(folders.current[0]?.isUnreadable).toBe(true))
		expect(folders.current[0]?.artifacts).toEqual([])

		act(() => cloud.userAcls.put({ ...cloud.readAccess, subject_user_id: 'user' }))
		await waitFor(() => expect(paths(folders)).toHaveLength(2))
	})

	test('are not in the source task, and go when they are no longer shared', async () => {
		expect(show('design').current).toEqual([])
		const folders = show()
		await waitFor(() => expect(folders.current).toHaveLength(1))
		act(() => cloud.shares.remove('share'))
		await waitFor(() => expect(folders.current).toEqual([]))
	})

	test('are known only once the shares, the source tasks, who can open them and their files have synced', async () => {
		const shares = syncedRows([cloud.share], { ready: false })
		const artifacts = syncedRows<ReturnType<typeof cloud.artifact>>(
			[cloud.artifact('colors', 'design', 'tokens/colors.md')],
			{ ready: false },
		)
		app.collections = {
			...cloud.collections,
			sharedFoldersCollection: shares.collection,
			artifactsMetadataCollection: artifacts.collection,
		}
		const state = renderHook(() => useSharedFoldersState('checkout')).result
		await waitFor(() => expect(state.current.folders).toHaveLength(1))
		expect(state.current.isReady).toBe(false)

		act(() => shares.markReady())
		await waitFor(() => expect(state.current.folders[0]?.sourceTask).not.toBeNull())
		expect(state.current.isReady).toBe(false)

		act(() => artifacts.markReady())
		await waitFor(() => expect(state.current.isReady).toBe(true))
		expect(state.current.folders[0]?.artifacts.map(({ file_name }) => file_name)).toEqual([
			'design-tokens/colors.md',
		])
	})

	test('are known at once for a task with none', async () => {
		cloud.shares.remove('share')
		const state = renderHook(() => useSharedFoldersState('checkout')).result
		await waitFor(() => expect(state.current.isReady).toBe(true))
		expect(state.current.folders).toEqual([])
	})
})
