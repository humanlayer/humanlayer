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

const { app, api, showToast } = vi.hoisted(() => ({
	app: { collections: undefined as unknown, canEditTask: true },
	api: { folders: { share: vi.fn(), unshare: vi.fn() } },
	showToast: vi.fn<Toast>(),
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
vi.mock('@/minimalist/lib/use-copy', () => ({ useCopy: () => vi.fn() }))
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
	it('says where it comes from and lists its artifacts, read-only', async () => {
		await shown()
		expect(row()).toHaveAccessibleName('design-tokens, 2 artifacts, Shared from Design system, read-only')
		fireEvent.click(row()!)
		expect(screen.getByRole('button', { name: 'colors.md' })).toHaveAttribute('title', 'design-tokens/colors.md')

		menu(/^img, /)
		expect(screen.getByText('Copy path')).toBeInTheDocument()
		expect(screen.queryByText(/^Delete|Stop sharing/)).toBeNull()
		menu('colors.md')
		expect(screen.queryByText(/^Delete/)).toBeNull()
	})

	it('expands for an artifact in it that a link opens', async () => {
		render(tree('colors'))
		const open = await screen.findByRole('button', { name: 'colors.md' })
		expect(open).toHaveAttribute('aria-current', 'page')
		fireEvent.click(open)
		expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'colors' }))
	})

	it('shows no file or task name if you cannot open the source task', async () => {
		cloud.organizationAcls.remove('acl')
		await shown('another task')
		fireEvent.click(row()!)
		expect(document.body.innerHTML).not.toMatch(/Design system|colors\.md|logo/)
	})

	it('goes at once when you stop sharing it, and undo shares it again', async () => {
		await shown()
		menu(/^design-tokens, /)
		expect(screen.queryByText('Delete folder')).toBeNull()
		fireEvent.click(screen.getByText('Stop sharing'))
		expect(row()).toBeNull()

		await waitFor(() => expect(showToast).toHaveBeenCalled())
		act(() => showToast.mock.lastCall?.[1]?.run())
		await waitFor(() => expect(row()).toBeInTheDocument())
		expect(api.folders.share).toHaveBeenCalled()
	})
})
