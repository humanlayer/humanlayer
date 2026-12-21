import type { ArtifactMetadata } from '@humanlayer/db/tables/artifacts'
import { isAtArtifactPath } from '@humanlayer/riptide-api-contract/lib/filename-validation'
import { ORPCError } from '@orpc/client'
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
	useSync: () => ({ artifactsMetadataCollection: app.collection, artifactsCollection: app.collection }),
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
				is_deleted: false,
			}) as ArtifactMetadata,
	)
	let write: (matches: (row: ArtifactMetadata) => boolean, fields: Partial<ArtifactMetadata>) => string[] = () => []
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
			return changed.map(({ id }) => id)
		}
	}
	const collection = createCollection({ getKey: (row: ArtifactMetadata) => row.id, sync: { sync }, startSync: true })
	return { collection, write: (...change: Parameters<typeof write>) => write(...change) }
}

let server: ReturnType<typeof syncedArtifacts>
const isAt = (paths: string[]) => (row: ArtifactMetadata) => paths.some((path) => isAtArtifactPath(row.file_name, path))

beforeEach(() => {
	localStorage.clear()
	vi.resetAllMocks()
	app.canEditTask = true
	server = syncedArtifacts(['notes.md', 'screens/a.png', 'screens/old/b.png', 'screenshots/c.png'])
	app.collection = server.collection
	api.artifacts.delete.mockImplementation(async ({ paths }: { paths: string[] }) => {
		const matches = isAt(paths)
		const artifactIds = server.write((row) => matches(row) && !row.is_deleted, { is_deleted: true })
		return { artifactIds, transactionId: '1' }
	})
	api.artifacts.restore.mockImplementation(async ({ artifactIds }: { artifactIds: string[] }) => {
		server.write((row) => artifactIds.includes(row.id), { is_deleted: false })
		return { transactionId: '2' }
	})
	api.artifacts.updateDeletionStatus.mockImplementation(
		async ({ artifactId, isDeleted }: { artifactId: string; isDeleted: boolean }) => {
			server.write((row) => row.id === artifactId, { is_deleted: isDeleted })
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
/** A server call that answers only when you let it. */
function held() {
	let fail: (error: Error) => void = () => {}
	const answer = new Promise<never>((_, reject) => {
		fail = reject
	})
	return { answer, fail: () => fail(new Error('offline')) }
}

describe('deleting a folder', () => {
	it('hides the folder at once, says how much it deleted, and undo brings it back by its IDs', async () => {
		renderTree()
		deleteFolder('screens')
		expect(row('screens')).toBeNull()
		expect(row('screenshots')).toBeInTheDocument()

		await waitFor(() => expect(showToast).toHaveBeenCalled())
		// The toasts here say what failed, so the app's generic error toast stays quiet.
		expect(api.artifacts.delete).toHaveBeenCalledWith(
			{ taskId: 'task', paths: ['screens/'] },
			{ context: { silent: true } },
		)
		const [message, undo] = showToast.mock.lastCall!
		expect([message, undo?.label]).toEqual(['Deleted screens · 2 artifacts', 'Undo'])

		act(() => undo?.run())
		expect(row('screens')).toBeInTheDocument()
		// A failed undo says why in its own toast, so the app's generic error toast stays quiet.
		await waitFor(() =>
			expect(api.artifacts.restore).toHaveBeenCalledWith(
				{ taskId: 'task', artifactIds: ['screens/a.png', 'screens/old/b.png'] },
				{ context: { silent: true } },
			),
		)
		await waitFor(() => expect(row('screens')).toHaveAccessibleName('screens, 2 artifacts'))
	})

	it('brings the folder back and says so when the delete fails', async () => {
		const call = held()
		api.artifacts.delete.mockReturnValue(call.answer)
		renderTree()
		deleteFolder('screens')
		expect(row('screens')).toBeNull()

		call.fail()
		await waitFor(() => expect(row('screens')).toBeInTheDocument())
		expect(showToast.mock.lastCall).toEqual(['Could not delete screens. It is back in the list.'])
	})

	it.each([
		['NOT_FOUND', 'Could not delete screens. It is no longer in this task.'],
		['FORBIDDEN', "Could not delete screens. You can no longer edit this task. Ask the task's owner for access."],
	])('says why the delete failed on %s, rather than that the folder is back', async (code, message) => {
		api.artifacts.delete.mockRejectedValue(new ORPCError(code, { message: 'The server says why' }))
		renderTree()
		deleteFolder('screens')
		await waitFor(() => expect(showToast).toHaveBeenLastCalledWith(message))
	})

	it('keeps the folder deleted and says so when the undo fails', async () => {
		api.artifacts.restore.mockRejectedValue(new Error('offline'))
		renderTree()
		deleteFolder('screens')
		await waitFor(() => expect(showToast).toHaveBeenCalled())
		const [, undo] = showToast.mock.lastCall!

		act(() => undo?.run())
		await waitFor(() => expect(showToast).toHaveBeenLastCalledWith('Could not restore screens. Try again.'))
		await waitFor(() => expect(row('screens')).toBeNull())
	})

	it.each([
		[
			'BAD_REQUEST',
			'Could not restore screens. A folder that another task shares with this one is now at its path, so it stays deleted.',
		],
		['NOT_FOUND', 'Could not restore screens. It is no longer in this task.'],
		['FORBIDDEN', "Could not restore screens. You can no longer edit this task. Ask the task's owner for access."],
	])('says why the undo failed, without asking you to try again, on %s', async (code, message) => {
		api.artifacts.restore.mockRejectedValue(new ORPCError(code, { message: 'The server says why' }))
		renderTree()
		deleteFolder('screens')
		await waitFor(() => expect(showToast).toHaveBeenCalled())
		const [, undo] = showToast.mock.lastCall!

		act(() => undo?.run())
		await waitFor(() => expect(showToast).toHaveBeenLastCalledWith(message))
	})

	it('offers it only to people who can edit the task', () => {
		app.canEditTask = false
		renderTree()
		fireEvent.contextMenu(row('screens')!)
		expect(screen.getByText('Copy path')).toBeInTheDocument()
		expect(screen.queryByText('Delete folder')).toBeNull()
	})
})

describe('deleting one artifact', () => {
	it('hides it at once, and undo brings it back', async () => {
		renderTree()
		fireEvent.contextMenu(screen.getByRole('button', { name: 'notes.md' }))
		fireEvent.click(screen.getByText('Delete'))
		expect(screen.queryByRole('button', { name: 'notes.md' })).toBeNull()

		await waitFor(() => expect(showToast).toHaveBeenCalled())
		expect(api.artifacts.updateDeletionStatus).toHaveBeenCalledWith(
			{ artifactId: 'notes.md', isDeleted: true },
			{ context: { silent: true } },
		)
		const [message, undo] = showToast.mock.lastCall!
		expect([message, undo?.label]).toEqual(['Deleted notes.md', 'Undo'])
		act(() => undo?.run())
		await waitFor(() =>
			expect(api.artifacts.updateDeletionStatus).toHaveBeenLastCalledWith(
				{ artifactId: 'notes.md', isDeleted: false },
				{ context: { silent: true } },
			),
		)
		expect(screen.getByRole('button', { name: 'notes.md' })).toBeInTheDocument()
	})

	it('says so when the undo fails because the artifact is no longer in the task', async () => {
		renderTree()
		fireEvent.contextMenu(screen.getByRole('button', { name: 'notes.md' }))
		fireEvent.click(screen.getByText('Delete'))
		await waitFor(() => expect(showToast).toHaveBeenCalled())
		const [, undo] = showToast.mock.lastCall!

		api.artifacts.updateDeletionStatus.mockRejectedValue(
			new ORPCError('NOT_FOUND', { data: { message: 'Artifact not found' } }),
		)
		act(() => undo?.run())
		await waitFor(() =>
			expect(showToast).toHaveBeenLastCalledWith('Could not restore notes.md. It is no longer in this task.'),
		)
	})
})

it('has no Trash row, even when the task has deleted artifacts', async () => {
	renderTree()
	act(() => {
		server.write((artifact) => artifact.file_name === 'notes.md', { is_deleted: true })
	})
	await waitFor(() => expect(screen.queryByRole('button', { name: 'notes.md' })).toBeNull())
	expect(screen.queryByText('Trash')).toBeNull()
	expect(screen.queryByRole('button', { name: /^Trash/ })).toBeNull()
})
