import type { ArtifactMetadata } from '@humanlayer/db/tables/artifacts'
import { isAtArtifactPath } from '@humanlayer/riptide-api-contract/lib/filename-validation'
import { createCollection, type SyncConfig } from '@tanstack/db'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MinimalistPortalContext } from '@/minimalist/lib/portal'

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
	app: { collection: undefined as unknown, canEditTask: true },
	api: { artifacts: { delete: vi.fn(), restore: vi.fn(), updateDeletionStatus: vi.fn() } },
	showToast: vi.fn<Toast>(),
}))
vi.mock('@/components/providers/SyncProvider', () => ({
	useSync: () => ({ artifactsMetadataCollection: app.collection }),
	useSyncInternal: () => ({ confirmTx: { artifactsMetadata: async () => {} } }),
}))
vi.mock('@/orpc/client', () => ({ useRiptideApi: () => ({ client: api }) }))
vi.mock('@/hooks/use-browser-auth', () => ({ useBrowserAuth: () => ({ user: { id: 'user' } }) }))
vi.mock('@/hooks/useTaskPermissions', () => ({ useTaskPermissions: () => ({ canEditTask: app.canEditTask }) }))
vi.mock('@/hooks/live-queries/useSharedFolders', () => ({ useSharedFolders: () => [] }))
vi.mock('@/hooks/useLocalTaskArtifactDirectory', () => ({ useLocalTaskArtifactDirectory: () => null }))
vi.mock('@/minimalist/lib/ui-state', () => ({ useUi: () => ({ showToast }) }))
vi.mock('@/minimalist/lib/use-copy', () => ({ useCopy: () => vi.fn() }))
vi.mock('@/minimalist/lib/data', async () => ({
	useTask: () => ({ task: { id: 'task', slug: 'fix-login' } }),
	useTaskArtifacts: (await import('@/hooks/live-queries/useTaskArtifacts')).useTaskArtifacts,
}))

const inTrash = { is_deleted: true, deleted_at: 5n, trash_batch_id: 'batch-1' }
const outOfTrash = { is_deleted: false, deleted_at: null, trash_batch_id: null }

/** The rows on the server. `write` changes them and syncs the change, as Electric does. */
function syncedArtifacts(names: string[]) {
	let rows = names.map(
		(file_name, index) =>
			({
				id: file_name,
				task_id: 'task',
				file_name,
				storage_type: 'postgres',
				last_updated_at: BigInt(index),
				...outOfTrash,
			}) as ArtifactMetadata,
	)
	let write: (matches: (row: ArtifactMetadata) => boolean, fields: Partial<ArtifactMetadata>) => number = () => 0
	const sync: SyncConfig<ArtifactMetadata>['sync'] = ({ begin, write: send, commit, markReady }) => {
		begin()
		for (const value of rows) send({ type: 'insert', value })
		commit()
		markReady()
		write = (matches, fields) => {
			const changed = rows.filter(matches).map((row) => ({ ...row, ...fields }))
			rows = rows.map((row) => changed.find(({ id }) => id === row.id) ?? row)
			begin()
			for (const value of changed) send({ type: 'update', value })
			commit()
			return changed.length
		}
	}
	const collection = createCollection({ getKey: (row: ArtifactMetadata) => row.id, sync: { sync }, startSync: true })
	return { collection, write: (...change: Parameters<typeof write>) => write(...change) }
}

let server: ReturnType<typeof syncedArtifacts>

beforeEach(() => {
	localStorage.clear()
	vi.resetAllMocks()
	app.canEditTask = true
	server = syncedArtifacts(['notes.md', 'screens/a.png', 'screens/old/b.png', 'screenshots/c.png'])
	app.collection = server.collection
	api.artifacts.delete.mockImplementation(async ({ paths }: { paths: string[] }) => ({
		batchId: 'batch-1',
		count: server.write((row) => paths.some((path) => isAtArtifactPath(row.file_name, path)), inTrash),
		transactionId: '1',
	}))
	api.artifacts.restore.mockImplementation(async ({ batchId }: { batchId: string }) => ({
		count: server.write((row) => row.trash_batch_id === batchId, outOfTrash),
		transactionId: '2',
	}))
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
/** A server call that answers only when you let it. */
function held() {
	let fail: (error: Error) => void = () => {}
	const answer = new Promise<never>((_, reject) => {
		fail = reject
	})
	return { answer, fail: () => fail(new Error('offline')) }
}

describe('deleting a folder', () => {
	it('hides the folder at once, says how much it deleted, and undo brings it back', async () => {
		renderTree()
		deleteFolder('screens')
		expect(row('screens')).toBeNull()
		expect(row('screenshots')).toBeInTheDocument()

		await waitFor(() => expect(showToast).toHaveBeenCalled())
		expect(api.artifacts.delete).toHaveBeenCalledWith({ taskId: 'task', paths: ['screens/'] })
		const [message, undo] = showToast.mock.lastCall!
		expect([message, undo?.label]).toEqual(['Deleted screens · 2 artifacts', 'Undo'])

		act(() => undo?.run())
		expect(row('screens')).toBeInTheDocument()
		await waitFor(() => expect(api.artifacts.restore).toHaveBeenCalledWith({ taskId: 'task', batchId: 'batch-1' }))
		await waitFor(() => expect(row('Trash')).toBeNull())
		expect(row('screens')).toBeInTheDocument()
	})

	it('brings the folder back and says so when the delete fails', async () => {
		const call = held()
		api.artifacts.delete.mockReturnValue(call.answer)
		renderTree()
		deleteFolder('screens')
		expect(row('screens')).toBeNull()
		// Nothing can be restored until the server answers.
		expect(row('Trash')).toBeNull()

		call.fail()
		await waitFor(() => expect(row('screens')).toBeInTheDocument())
		expect(showToast.mock.lastCall).toEqual(['Could not delete screens. It is back in the list.'])
	})

	it('offers it only to people who can edit the task', () => {
		app.canEditTask = false
		renderTree()
		fireEvent.contextMenu(row('screens')!)
		expect(screen.getByText('Copy path')).toBeInTheDocument()
		expect(screen.queryByText('Delete folder')).toBeNull()
	})
})

describe('the Trash row', () => {
	const openTrash = () => fireEvent.click(row('Trash')!)
	/** Syncs a delete and waits until the Trash row shows it. */
	const synced = async (change: () => void) => {
		act(change)
		await waitFor(() => expect(row('Trash')).toBeInTheDocument())
	}

	it('is hidden while empty, then lists each delete and restores it', async () => {
		renderTree()
		expect(row('Trash')).toBeNull()
		await synced(() => server.write((artifact) => artifact.file_name.startsWith('screens/'), inTrash))
		expect(row('Trash')).toHaveAccessibleName('Trash, 2 artifacts')
		expect(screen.queryByRole('button', { name: 'Restore screens' })).toBeNull()

		openTrash()
		fireEvent.click(screen.getByRole('button', { name: 'Restore screens' }))
		expect(row('screens')).toBeInTheDocument()
		expect(row('Trash')).toBeNull()
		await waitFor(() => expect(api.artifacts.restore).toHaveBeenCalledWith({ taskId: 'task', batchId: 'batch-1' }))
	})

	it('keeps the entry and says so when the restore fails', async () => {
		api.artifacts.restore.mockRejectedValue(new Error('offline'))
		renderTree()
		await synced(() => server.write((artifact) => artifact.file_name === 'notes.md', inTrash))
		openTrash()
		fireEvent.click(screen.getByRole('button', { name: 'Restore notes.md' }))
		await waitFor(() =>
			expect(showToast).toHaveBeenCalledWith('Could not restore notes.md. It is still in the trash.'),
		)
		expect(row('Trash')).toBeInTheDocument()
	})

	it('restores an artifact deleted before deletes were batches', async () => {
		api.artifacts.updateDeletionStatus.mockResolvedValue({ success: true, transactionId: '3' })
		renderTree()
		await synced(() => server.write((artifact) => artifact.file_name === 'notes.md', { is_deleted: true }))
		openTrash()
		fireEvent.click(screen.getByRole('button', { name: 'Restore notes.md' }))
		await waitFor(() =>
			expect(api.artifacts.updateDeletionStatus).toHaveBeenCalledWith({
				artifactId: 'notes.md',
				isDeleted: false,
			}),
		)
	})

	it('shows what was deleted, without Restore, to people who cannot edit the task', async () => {
		app.canEditTask = false
		renderTree()
		await synced(() => server.write((artifact) => artifact.file_name === 'notes.md', inTrash))
		openTrash()
		expect(screen.getByText('notes.md')).toBeInTheDocument()
		expect(screen.queryByRole('button', { name: 'Restore notes.md' })).toBeNull()
	})
})
