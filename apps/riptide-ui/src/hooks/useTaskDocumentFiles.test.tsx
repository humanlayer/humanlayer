import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { syncedRows, syncedSharedFolder } from '../../test/helpers/synced-rows'
import { useTaskDocumentFiles } from './useTaskDocumentFiles'

const app = vi.hoisted(() => ({ collections: undefined as unknown }))
vi.mock('@/components/providers/SyncProvider', () => ({ useSync: () => app.collections }))
vi.mock('@/hooks/use-browser-auth', () => ({ useBrowserAuth: () => ({ user: { id: 'user' } }) }))

let cloud: ReturnType<typeof syncedSharedFolder>
beforeEach(() => {
	cloud = syncedSharedFolder()
	app.collections = cloud.collections
})

describe('the files a task document names', () => {
	test('are not ready while the folders other tasks share with the task load', async () => {
		const shares = syncedRows([cloud.share], { ready: false })
		app.collections = { ...cloud.collections, sharedFoldersCollection: shares.collection }
		const files = renderHook(() => useTaskDocumentFiles('plan')).result
		await waitFor(() => expect(files.current.find('plan.md')).toMatchObject({ artifact: { id: 'plan' } }))
		expect(files.current.isReady).toBe(false)

		act(() => shares.markReady())
		await waitFor(() => expect(files.current.isReady).toBe(true))
		expect(files.current.find('design-tokens/colors.md')).toMatchObject({ artifact: { id: 'colors' } })
	})

	test('leave web addresses to the browser before the document row arrives', () => {
		const files = renderHook(() => useTaskDocumentFiles('not-synced-yet')).result
		expect(files.current.find('https://example.com/logo.png')).toEqual({ kind: 'url' })
		expect(files.current.find('plan.md')).toMatchObject({ kind: 'task', artifact: undefined })
	})

	test('open a file of a shared folder in the task the document is in', async () => {
		const files = renderHook(() => useTaskDocumentFiles('plan')).result
		await waitFor(() => expect(files.current.isReady).toBe(true))
		expect(files.current.find('design-tokens/colors.md')).toMatchObject({
			artifact: { id: 'colors', task_id: 'design' },
			taskId: 'checkout',
		})
	})
})
