import type { Task } from '@humanlayer/db/tables/tasks'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import { MinimalistPortalContext } from '@/minimalist/lib/portal'

import { ArtifactView } from './ArtifactPanel'

const cloud = vi.hoisted(() => ({
	archived: [] as Array<Record<string, unknown>>,
	version: async (): Promise<unknown> => undefined,
	stored: { storage_type: 's3', content: '' },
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
					list: query('list', async () => ({ latest: { createdAt: 3 }, archived: cloud.archived })),
					get: query('get', () => cloud.version()),
				},
			},
		},
	}),
}))
vi.mock('@/hooks/live-queries/useArtifactContent', () => ({
	useArtifactContent: () => ({ artifact: cloud.stored, isLoading: false }),
}))
vi.mock('@/hooks/live-queries/useSharedFolders', () => ({ useSharedFolders: () => [] }))
vi.mock('@/components/providers/SyncProvider', () => ({
	useSync: () => ({ artifactsMetadataCollection: { get: () => undefined, toArray: [] } }),
}))

const first = { id: 'v1', label: 'Version 1', versionNumber: 1, createdAt: 1, storageType: 's3' }
const show = (fileName: string) => {
	const client = new QueryClient()
	const view = (last_updated_at: bigint) => {
		const artifact = { id: 'a', file_name: fileName, storage_type: 's3', last_updated_at } as TaskArtifact
		return (
			<MinimalistPortalContext value={document.body}>
				<QueryClientProvider client={client}>
					<ArtifactView task={{ id: 'task' } as Task} artifact={artifact} sessionId={null} />
				</QueryClientProvider>
			</MinimalistPortalContext>
		)
	}
	const { rerender } = render(view(3n))
	return { saveOver: () => rerender(view(4n)) }
}
const openFirstVersion = async () => {
	fireEvent.click(await screen.findByRole('button', { name: 'Versions' }))
	fireEvent.click(await screen.findByText('Version 1'))
}

beforeEach(() => {
	HTMLDialogElement.prototype.showModal = function () {
		this.open = true
	}
	HTMLDialogElement.prototype.close = function () {
		this.open = false
	}
	cloud.archived = [first]
	cloud.version = async () => ({ ...first, content: '', downloadUrl: 'https://files.test/first' })
	cloud.stored = { storage_type: 's3', content: '' }
})
afterEach(cleanup)

describe('an image', () => {
	it('shows an earlier version and goes back to the latest', async () => {
		show('shot.png')
		expect((await screen.findByRole('img')).getAttribute('src')).toBe('https://files.test/latest')

		await openFirstVersion()
		expect((await screen.findByRole('img')).getAttribute('src')).toBe('https://files.test/first')
		expect(screen.getByRole('link', { name: 'Open original' }).getAttribute('href')).toBe(
			'https://files.test/first',
		)

		fireEvent.click(screen.getByRole('button', { name: 'Back to latest' }))
		expect(screen.getByRole('img').getAttribute('src')).toBe('https://files.test/latest')
	})

	it('shows an earlier version that is text', async () => {
		cloud.version = async () => ({ ...first, storageType: 'postgres', content: 'not an image yet' })
		show('shot.png')
		await openFirstVersion()
		expect(await screen.findByText('not an image yet')).toBeInTheDocument()
		expect(screen.queryByRole('img')).toBeNull()
	})

	it('has no version menu until something is saved over it', async () => {
		cloud.archived = []
		const { saveOver } = show('shot.png')
		await screen.findByRole('img')
		expect(screen.queryByRole('button', { name: 'Versions' })).toBeNull()

		cloud.archived = [first]
		saveOver()
		expect(await screen.findByRole('button', { name: 'Versions' })).toBeEnabled()
	})

	it('says so when a version cannot load, instead of showing the latest as if it were that one', async () => {
		cloud.version = () => Promise.reject(new Error('offline'))
		show('shot.png')
		await openFirstVersion()
		expect(await screen.findByText(/Could not load this version\./)).toBeInTheDocument()
		expect(screen.queryByRole('img')).toBeNull()
	})
})

describe('a web page', () => {
	it('shows an earlier version that is a file', async () => {
		show('report.html')
		expect((await screen.findByTitle('report.html')).getAttribute('src')).toBe('https://files.test/latest')
		await openFirstVersion()
		await screen.findByRole('button', { name: 'Back to latest' })
		expect(screen.getByTitle('report.html').getAttribute('src')).toBe('https://files.test/first')
	})

	it('shows an earlier version that is text', async () => {
		cloud.version = async () => ({ ...first, storageType: 'postgres', content: '<p>first</p>' })
		show('report.html')
		await openFirstVersion()
		await screen.findByRole('button', { name: 'Back to latest' })
		const page = screen.getByTitle('report.html')
		expect([page.getAttribute('srcdoc'), page.getAttribute('src')]).toEqual(['<p>first</p>', null])
	})
})
