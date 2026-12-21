import type { ArtifactMetadata } from '@humanlayer/db/tables/artifacts'
import { isAtArtifactPath } from '@humanlayer/riptide-api-contract/lib/filename-validation'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MinimalistPortalContext } from '@/minimalist/lib/portal'

import { syncedRows } from '../../../test/helpers/synced-rows'
import { ArtifactTree } from './ArtifactTree'

// jsdom has no modal dialogs; the menu only needs them to open.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
	this.open = true
}
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
	this.open = false
}

type Toast = (message: string, action?: { label: string; run: () => void }) => void

const { app, api, showToast } = vi.hoisted(() => ({
	app: { collection: undefined as unknown },
	api: { artifacts: { delete: vi.fn(), restore: vi.fn(), updateDeletionStatus: vi.fn() } },
	showToast: vi.fn<Toast>(),
}))
vi.mock('@/components/providers/SyncProvider', () => ({
	useSync: () => ({ artifactsMetadataCollection: app.collection, artifactsCollection: app.collection }),
	useSyncInternal: () => ({ confirmTx: { artifactsMetadata: async () => {} } }),
}))
vi.mock('@/orpc/client', () => ({ useRiptideApi: () => ({ client: api }) }))
vi.mock('@/hooks/use-browser-auth', () => ({ useBrowserAuth: () => ({ user: { id: 'user' } }) }))
vi.mock('@/hooks/useTaskPermissions', () => ({ useTaskPermissions: () => ({ canEditTask: true }) }))
vi.mock('@/hooks/live-queries/useSharedFolders', () => ({ useSharedFolders: () => [] }))
vi.mock('@/hooks/useLocalTaskArtifactDirectory', () => ({ useLocalTaskArtifactDirectory: () => null }))
vi.mock('@/minimalist/lib/ui-state', () => ({ useUi: () => ({ showToast }) }))
vi.mock('@/minimalist/lib/use-copy', () => ({ useCopy: () => vi.fn() }))
vi.mock('@/minimalist/lib/data', async () => ({
	useTask: () => ({ task: { id: 'task', slug: 'fix-login' } }),
	useTaskArtifacts: (await import('@/hooks/live-queries/useTaskArtifacts')).useTaskArtifacts,
}))

let server: ReturnType<typeof syncedRows<ArtifactMetadata>>
/** Changes the rows on the server that match, and syncs the change as Electric does. */
function write(matches: (row: ArtifactMetadata) => boolean, fields: Partial<ArtifactMetadata>) {
	const changed = server.rows().filter(matches)
	for (const row of changed) server.put({ ...row, ...fields })
	return changed.map(({ id }) => id)
}
const isAt = (paths: string[]) => (row: ArtifactMetadata) => paths.some((path) => isAtArtifactPath(row.file_name, path))

beforeEach(() => {
	localStorage.clear()
	vi.resetAllMocks()
	const names = ['notes.md', 'screens/a.png', 'screens/old/b.png', 'screenshots/c.png']
	server = syncedRows(
		names.map(
			(file_name, index) =>
				({
					id: file_name,
					task_id: 'task',
					file_name,
					storage_type: 'postgres',
					last_updated_at: BigInt(index),
					is_deleted: false,
				}) as ArtifactMetadata,
		),
	)
	app.collection = server.collection
	api.artifacts.delete.mockImplementation(async ({ paths }: { paths: string[] }) => {
		const matches = isAt(paths)
		const artifactIds = write((row) => matches(row) && !row.is_deleted, { is_deleted: true })
		return { artifactIds, transactionId: '1' }
	})
	api.artifacts.restore.mockImplementation(async ({ artifactIds }: { artifactIds: string[] }) => {
		write((row) => artifactIds.includes(row.id), { is_deleted: false })
		return { transactionId: '2' }
	})
	api.artifacts.updateDeletionStatus.mockImplementation(
		async ({ artifactId, isDeleted }: { artifactId: string; isDeleted: boolean }) => {
			write((row) => row.id === artifactId, { is_deleted: isDeleted })
			return { success: true, transactionId: '3' }
		},
	)
})
afterEach(cleanup)

const renderTree = () =>
	render(
		<MinimalistPortalContext value={document.body}>
			<ArtifactTree taskId="task" onOpen={vi.fn()} />
		</MinimalistPortalContext>,
	)
const row = (name: string) => screen.queryByRole('button', { name: new RegExp(`^${name}, `) })
function deleteFolder(name: string) {
	fireEvent.contextMenu(row(name)!)
	fireEvent.click(screen.getByText('Delete folder'))
}
const undoLastToast = () => act(() => showToast.mock.lastCall?.[1]?.run())

describe('deleting a folder', () => {
	it('hides the folder at once, and undo brings back what it deleted', async () => {
		renderTree()
		deleteFolder('screens')
		expect(row('screens')).toBeNull()
		expect(row('screenshots')).toBeInTheDocument()

		await waitFor(() => expect(showToast).toHaveBeenCalled())
		undoLastToast()
		expect(row('screens')).toBeInTheDocument()
		await waitFor(() => expect(api.artifacts.restore).toHaveBeenCalled())
		await waitFor(() => expect(row('screens')).toHaveAccessibleName('screens, 2 artifacts'))
	})

	it('brings the folder back when the delete fails', async () => {
		api.artifacts.delete.mockRejectedValue(new Error('offline'))
		renderTree()
		deleteFolder('screens')
		await waitFor(() => expect(showToast).toHaveBeenCalled())
		expect(row('screens')).toBeInTheDocument()
	})
})

it('deleting one artifact hides it at once, and undo brings it back', async () => {
	renderTree()
	fireEvent.contextMenu(screen.getByRole('button', { name: 'notes.md' }))
	fireEvent.click(screen.getByText('Delete'))
	expect(screen.queryByRole('button', { name: 'notes.md' })).toBeNull()

	await waitFor(() => expect(showToast).toHaveBeenCalled())
	undoLastToast()
	await waitFor(() => expect(screen.getByRole('button', { name: 'notes.md' })).toBeInTheDocument())
})
