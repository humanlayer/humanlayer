import { ORPCError } from '@orpc/client'
import { renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { SharedFolder } from '@/hooks/live-queries/useSharedFolders'
import { shareAgainFailure, stopSharingFailure, useStopSharing } from '@/minimalist/lib/use-stop-sharing'

const { share, showToast } = vi.hoisted(() => ({
	share: vi.fn(() =>
		Promise.reject(new Error('This task already has something called design. Choose another name.')),
	),
	showToast: vi.fn(),
}))

vi.mock('@/orpc/client', () => ({ useRiptideApi: () => ({ client: { folders: { share } } }) }))
vi.mock('@/components/providers/SyncProvider', () => ({
	useSync: () => ({
		sharedFoldersCollection: {},
		artifactsMetadataCollection: { toArray: [{ task_id: 'task', file_name: 'design', is_deleted: false }] },
	}),
	useSyncInternal: () => ({ confirmTx: { sharedFolders: vi.fn() } }),
}))
vi.mock('@/actions/folders', () => ({
	createSharedFolderActions: () => ({
		unshareFolder: () => ({ isPersisted: { promise: Promise.resolve() } }),
	}),
}))
vi.mock('@/minimalist/lib/ui-state', () => ({ useUi: () => ({ showToast }) }))

describe('useStopSharing', () => {
	it('explains a failed undo itself, so the server message does not replace it', async () => {
		const { result } = renderHook(() => useStopSharing())
		result.current({
			id: 'share',
			taskId: 'task',
			name: 'design',
			sourceTaskId: 'source',
			sourcePath: 'tokens',
			sourceTask: {} as NonNullable<SharedFolder['sourceTask']>,
			isUnreadable: false,
			artifacts: [],
		})
		await waitFor(() => expect(showToast).toHaveBeenCalledWith('Stopped sharing design', expect.anything()))
		const [, undo] = showToast.mock.calls[0] as unknown as [string, { run: () => void }]
		undo.run()
		await waitFor(() => expect(showToast).toHaveBeenCalledTimes(2))
		// The API client shows a failed call's message as a toast unless the call is silent.
		expect(share).toHaveBeenCalledWith(expect.anything(), { context: { silent: true } })
		expect(showToast).toHaveBeenLastCalledWith(shareAgainFailure('design', ['design']))
	})
})

describe('stopSharingFailure', () => {
	it('says the folder is gone when someone stopped sharing it first, rather than that it is back', () => {
		expect(stopSharingFailure('design', new ORPCError('NOT_FOUND'))).toBe(
			'Could not stop sharing design. It is no longer shared with this task.',
		)
		expect(stopSharingFailure('design', new ORPCError('FORBIDDEN'))).toBe(
			"Could not stop sharing design. You can no longer edit this task. Ask the task's owner for access.",
		)
		expect(stopSharingFailure('design', new Error('offline'))).toBe(
			'Could not stop sharing design. It is back in the list.',
		)
	})
})

describe('shareAgainFailure', () => {
	it('says a file of the task now has the name, and what to do about it', () => {
		expect(shareAgainFailure('design', ['plan.md', 'design'])).toBe(
			'Could not share design again. This task now has an artifact called design. Rename or delete it, then ask the agent to share design again.',
		)
		expect(shareAgainFailure('design', ['design/board.html'])).toBe(
			'Could not share design again. This task now has its own design folder. Rename or delete it, then ask the agent to share design again.',
		)
	})

	it('falls back to asking the agent when nothing in the task has the name', () => {
		expect(shareAgainFailure('design', ['plan.md', 'designs/board.html'])).toBe(
			'Could not share design again. Ask the agent to share it with this task.',
		)
	})
})
