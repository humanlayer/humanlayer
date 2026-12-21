import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import { MinimalistPortalContext } from '@/minimalist/lib/portal'

import { syncedSharedFolder } from '../../../test/helpers/synced-rows'
import { ArtifactTree } from './ArtifactTree'

// jsdom has no modal dialogs; the menu only needs them to open.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
	this.open = true
}
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
	this.open = false
}

type Toast = (message: string, action?: { label: string; run: () => void }) => void

const { app, api, showToast, copy } = vi.hoisted(() => ({
	app: { collections: undefined as unknown, canEditTask: true },
	api: { folders: { share: vi.fn(), unshare: vi.fn() } },
	showToast: vi.fn<Toast>(),
	copy: vi.fn(),
}))
vi.mock('@/components/providers/SyncProvider', () => ({
	useSync: () => app.collections,
	useSyncInternal: () => ({ confirmTx: { sharedFolders: async () => {} } }),
}))
vi.mock('@/orpc/client', () => ({ useRiptideApi: () => ({ client: api }) }))
vi.mock('@/hooks/use-browser-auth', () => ({ useBrowserAuth: () => ({ user: { id: 'user' } }) }))
vi.mock('@/hooks/useTaskPermissions', () => ({ useTaskPermissions: () => ({ canEditTask: app.canEditTask }) }))
vi.mock('@/hooks/useLocalTaskArtifactDirectory', () => ({ useLocalTaskArtifactDirectory: () => null }))
vi.mock('@/minimalist/lib/ui-state', () => ({ useUi: () => ({ showToast }) }))
vi.mock('@/minimalist/lib/use-copy', () => ({ useCopy: () => copy }))
vi.mock('@/minimalist/lib/data', async () => ({
	useTask: () => ({ task: { id: 'checkout', slug: 'checkout-slug' } }),
	useTaskArtifacts: (await import('@/hooks/live-queries/useTaskArtifacts')).useTaskArtifacts,
}))

let cloud: ReturnType<typeof syncedSharedFolder>
beforeEach(() => {
	localStorage.clear()
	vi.resetAllMocks()
	app.canEditTask = true
	cloud = syncedSharedFolder()
	app.collections = cloud.collections
	api.folders.unshare.mockImplementation(async () => {
		cloud.shares.remove('share')
		return { transactionId: '1' }
	})
	api.folders.share.mockImplementation(async () => {
		cloud.shares.put({ ...cloud.share, id: 'share-2' })
		return { sharedFolderId: 'share-2', transactionId: '2' }
	})
})
afterEach(cleanup)

const onOpen = vi.fn<(artifact: TaskArtifact) => void>()
const tree = (selectedId?: string) => (
	<MinimalistPortalContext value={document.body}>
		<ArtifactTree taskId="checkout" selectedId={selectedId} onOpen={onOpen} />
	</MinimalistPortalContext>
)
const row = () => screen.queryByRole('button', { name: /^design-tokens, / })
/** Shows the tree once it has what you can read of the folder. */
const shown = async (source = 'Design system') => {
	render(tree())
	await waitFor(() => expect(row()).toHaveAttribute('title', `Shared from ${source}, read-only`))
}
const menu = (name: RegExp | string) => fireEvent.contextMenu(screen.getByRole('button', { name }))

describe('a folder that another task shares', () => {
	it('says where it comes from, has its own icon and lists its artifacts', async () => {
		await shown()
		expect(row()).toHaveAccessibleName('design-tokens, 2 artifacts, Shared from Design system, read-only')
		expect(row()?.querySelector('.lucide-folder-up')).not.toBeNull()

		fireEvent.click(row()!)
		expect(screen.getByRole('button', { name: 'colors.md' })).toHaveAttribute('title', 'design-tokens/colors.md')
		const nested = screen.getByRole('button', { name: 'img, 1 artifact' })
		expect(nested.querySelector('.lucide-folder-up')).toBeNull()
	})

	it('expands for an artifact in it that a link opens', async () => {
		render(tree('colors'))
		const open = await screen.findByRole('button', { name: 'colors.md' })
		expect(open).toHaveAttribute('aria-current', 'page')
		fireEvent.click(open)
		expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'colors' }))
	})

	it('shows its name and a note, and no file or task name, if you cannot open the source task', async () => {
		cloud.organizationAcls.remove('acl')
		await shown('another task')
		fireEvent.click(row()!)
		await screen.findByText("You can't open the task these artifacts are in. Ask its owner for access.")
		expect(row()).toHaveAccessibleName('design-tokens, Shared from another task, read-only')
		expect(document.body.innerHTML).not.toMatch(/Design system|colors\.md|logo/)
	})

	it('stays in the list when its source folder has no artifacts left', async () => {
		cloud.artifacts.remove('colors')
		cloud.artifacts.remove('logo')
		await shown()
		fireEvent.click(row()!)
		expect(screen.getByText('No artifacts in this folder')).toBeInTheDocument()
	})

	it('offers no delete for the folders and artifacts in it', async () => {
		await shown()
		fireEvent.click(row()!)
		menu(/^img, /)
		expect(screen.getByText('Copy path')).toBeInTheDocument()
		expect(screen.queryByText('Stop sharing')).toBeNull()
		expect(screen.queryByText(/^Delete/)).toBeNull()
		fireEvent.click(screen.getByText('Copy path'))
		expect(copy.mock.lastCall?.[0]).toBe('.humanlayer/tasks/checkout-slug/design-tokens/img')

		menu('colors.md')
		expect(screen.queryByText(/^Delete/)).toBeNull()
		fireEvent.click(screen.getByText('Copy link'))
		expect(copy.mock.lastCall?.[0]).toMatch(/design.*colors/)
	})
})

describe('stopping a share', () => {
	const stop = () => {
		menu(/^design-tokens, /)
		expect(screen.queryByText('Delete folder')).toBeNull()
		fireEvent.click(screen.getByText('Stop sharing'))
	}

	it('removes the folder at once, and undo shares it again', async () => {
		await shown()
		stop()
		expect(row()).toBeNull()
		await waitFor(() => expect(showToast).toHaveBeenCalled())
		expect(api.folders.unshare).toHaveBeenCalledWith(
			{ taskId: 'checkout', name: 'design-tokens' },
			{ context: { silent: true } },
		)
		const [message, undo] = showToast.mock.lastCall!
		expect([message, undo?.label]).toEqual(['Stopped sharing design-tokens', 'Undo'])

		act(() => undo?.run())
		await waitFor(() => expect(row()).toBeInTheDocument())
		expect(api.folders.share).toHaveBeenCalledWith(
			{
				sourceTaskId: 'design',
				sourcePath: 'tokens',
				taskId: 'checkout',
				name: 'design-tokens',
			},
			{ context: { silent: true } },
		)
	})

	it('brings the folder back and says so when it fails', async () => {
		api.folders.unshare.mockRejectedValue(new Error('offline'))
		await shown()
		stop()
		await waitFor(() => expect(showToast).toHaveBeenCalled())
		expect(showToast.mock.lastCall).toEqual(['Could not stop sharing design-tokens. It is back in the list.'])
		expect(row()).toBeInTheDocument()
	})

	it('works without access to the source task, but has no undo then', async () => {
		cloud.organizationAcls.remove('acl')
		await shown('another task')
		stop()
		await waitFor(() => expect(showToast).toHaveBeenCalledWith('Stopped sharing design-tokens', undefined))
	})

	it('is only for people who can edit the task that shows the folder', async () => {
		app.canEditTask = false
		await shown()
		menu(/^design-tokens, /)
		expect(screen.getByText('Copy path')).toBeInTheDocument()
		expect(screen.queryByText('Stop sharing')).toBeNull()
	})
})
