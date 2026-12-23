import type { ArtifactMetadata } from '@humanlayer/db/tables/artifacts'
import { isAtArtifactPath } from '@humanlayer/riptide-api-contract/lib/filename-validation'
import { createCollection, type SyncConfig } from '@tanstack/db'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { useSettingsStore } from '@/hooks/stores/settingsStore'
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
	app: { collection: undefined as unknown },
	api: { artifacts: { delete: vi.fn(), restore: vi.fn() } },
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

/** Changes the rows on the server that match, and syncs the change as Electric does. */
let write: (matches: (row: ArtifactMetadata) => boolean, fields?: Partial<ArtifactMetadata>) => string[]

/** A collection that gets `rows`, then every `write`. */
function syncedArtifacts(rows: ArtifactMetadata[]) {
	const sync: SyncConfig<ArtifactMetadata>['sync'] = ({ begin, write: send, commit, markReady }) => {
		write = (matches, fields) => {
			const changed = rows.filter(matches)
			begin()
			for (const row of changed)
				send({ type: fields ? 'update' : 'insert', value: { ...Object.assign(row, fields) } })
			commit()
			return changed.map(({ id }) => id)
		}
		write(() => true)
		markReady()
	}
	return createCollection({ getKey: (row: ArtifactMetadata) => row.id, startSync: true, sync: { sync } })
}

beforeEach(() => {
	localStorage.clear()
	vi.resetAllMocks()
	useSettingsStore.setState({ artifactFoldersEnabled: true })
	const names = ['screens/a.png', 'screens/old/b.png', 'screenshots/c.png']
	const fields = { task_id: 'task', storage_type: 'postgres', is_deleted: false }
	const row = (file_name: string, index: number) =>
		({ ...fields, id: file_name, file_name, last_updated_at: BigInt(index) }) as ArtifactMetadata
	app.collection = syncedArtifacts(names.map(row))
	api.artifacts.delete.mockImplementation(async ({ paths }: { paths: string[] }) => {
		const isAt = (row: ArtifactMetadata) => paths.some((path) => isAtArtifactPath(row.file_name, path))
		return { artifactIds: write((row) => isAt(row) && !row.is_deleted, { is_deleted: true }), transactionId: '1' }
	})
	api.artifacts.restore.mockImplementation(async ({ artifactIds }: { artifactIds: string[] }) => {
		write((row) => artifactIds.includes(row.id), { is_deleted: false })
		return { transactionId: '2' }
	})
})
afterEach(cleanup)

const row = (name: string) => screen.queryByRole('button', { name: new RegExp(`^${name}, `) })

it('deleting a folder hides it at once, and undo brings back what it deleted', async () => {
	render(
		<MinimalistPortalContext value={document.body}>
			<ArtifactTree taskId="task" onOpen={vi.fn()} />
		</MinimalistPortalContext>,
	)
	fireEvent.contextMenu(row('screens')!)
	fireEvent.click(screen.getByText('Delete folder'))
	expect(row('screens')).toBeNull()
	expect(row('screenshots')).toBeInTheDocument()

	await waitFor(() => expect(showToast).toHaveBeenCalled())
	act(() => showToast.mock.lastCall?.[1]?.run())
	expect(row('screens')).toBeInTheDocument()
	await waitFor(() => expect(api.artifacts.restore).toHaveBeenCalled())
	await waitFor(() => expect(row('screens')).toHaveAccessibleName('screens, 2 artifacts'))
})
