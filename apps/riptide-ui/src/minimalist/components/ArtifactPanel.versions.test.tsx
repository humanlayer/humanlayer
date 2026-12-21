import type { Task } from '@humanlayer/db/tables/tasks'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import { MinimalistPortalContext } from '@/minimalist/lib/portal'

import { ArtifactView } from './ArtifactPanel'

const { first } = vi.hoisted(() => ({
	first: { id: 'v1', label: 'Version 1', versionNumber: 1, createdAt: 1, storageType: 's3' },
}))
const query = (key: string, answer: () => Promise<unknown>) => ({
	queryOptions: ({ input }: { input: unknown }) => ({ queryKey: [key, input], queryFn: answer }),
})
vi.mock('@/orpc/client', () => ({
	useRiptideApi: () => ({
		queryClient: {
			uploads: { downloadUrl: query('url', async () => ({ downloadUrl: 'https://files.test/latest' })) },
			artifacts: {
				versions: {
					list: query('list', async () => ({ latest: { createdAt: 3 }, archived: [first] })),
					get: query('get', async () => ({ ...first, content: '', downloadUrl: 'https://files.test/first' })),
				},
			},
		},
	}),
}))
vi.mock('@/hooks/live-queries/useArtifactContent', () => ({
	useArtifactContent: () => ({ artifact: { storage_type: 's3', content: '' }, isLoading: false }),
}))
vi.mock('@/hooks/live-queries/useSharedFolders', () => ({ useSharedFolders: () => [] }))
vi.mock('@/components/providers/SyncProvider', () => ({
	useSync: () => ({ artifactsMetadataCollection: { get: () => undefined, toArray: [] } }),
}))
// jsdom has no modal dialogs; the menu only needs them to open.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
	this.open = true
}
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
	this.open = false
}
afterEach(cleanup)

it('shows an earlier version of an image, and goes back to the latest', async () => {
	const artifact = { id: 'a', file_name: 'shot.png', storage_type: 's3', last_updated_at: 3n } as TaskArtifact
	render(
		<MinimalistPortalContext value={document.body}>
			<QueryClientProvider client={new QueryClient()}>
				<ArtifactView task={{ id: 'task' } as Task} artifact={artifact} sessionId={null} />
			</QueryClientProvider>
		</MinimalistPortalContext>,
	)
	expect((await screen.findByRole('img')).getAttribute('src')).toBe('https://files.test/latest')

	fireEvent.click(await screen.findByRole('button', { name: 'Versions' }))
	fireEvent.click(await screen.findByText('Version 1'))
	expect((await screen.findByRole('img')).getAttribute('src')).toBe('https://files.test/first')
	fireEvent.click(screen.getByRole('button', { name: 'Back to latest' }))
	expect(screen.getByRole('img').getAttribute('src')).toBe('https://files.test/latest')
})
