import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { syncedSharedFolder } from '../../../test/helpers/synced-rows'
import { useHtmlArtifactDocument } from './useHtmlArtifactDocument'

const app = vi.hoisted(() => ({ collections: undefined as unknown }))
vi.mock('@/components/providers/SyncProvider', () => ({ useSync: () => app.collections }))
vi.mock('@/hooks/use-browser-auth', () => ({ useBrowserAuth: () => ({ user: { id: 'user' } }) }))
vi.mock('@/orpc/client', () => ({ useRiptideApi: () => ({ queryClient: {} }) }))
vi.mock('@/hooks/live-queries/artifact-download-url-query', () => ({
	artifactDownloadUrlQueryOptions: (_api: unknown, { id }: { id: string }) => ({
		queryKey: ['url', id],
		queryFn: async () => ({ downloadUrl: `https://files.test/${id}` }),
	}),
}))

const page = '<img src="design-tokens/img/logo.png">'
let cloud: ReturnType<typeof syncedSharedFolder>
beforeEach(() => {
	cloud = syncedSharedFolder()
	cloud.artifacts.put(cloud.artifact('page', 'checkout', 'mockup.html'))
	app.collections = cloud.collections
	vi.stubGlobal('fetch', async () => new Response(page))
})
afterEach(() => vi.unstubAllGlobals())

const show = () => {
	const client = new QueryClient()
	const wrapper = ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={client}>{children}</QueryClientProvider>
	)
	const input = {
		artifactId: 'page',
		fileName: 'mockup.html',
		imageUrl: 'https://files.test/page',
		storageType: 's3',
	}
	return renderHook(() => useHtmlArtifactDocument(input), { wrapper }).result
}

test('a page gets the files it uses from a folder that another task shares', async () => {
	const html = show()
	await waitFor(() => expect(html.current).toContain('https://files.test/logo'))
})

test('a page does not get them once you lose access to the source task', async () => {
	const html = show()
	await waitFor(() => expect(html.current).toContain('https://files.test/logo'))
	act(() => cloud.organizationAcls.remove('acl'))
	await waitFor(() => expect(html.current).toBeNull())
})

test('a page reloads for a change to a shared file it uses, not to the others in the folder', async () => {
	const fetched: string[] = []
	cloud.artifacts.put(cloud.artifact('styles', 'checkout', 'styles.css'))
	vi.stubGlobal('fetch', async (url: string) => {
		fetched.push(url)
		return new Response(`${page}<link rel="stylesheet" href="styles.css">`)
	})
	const rewrites = () => fetched.filter((url) => url === 'https://files.test/styles').length
	const html = show()
	await waitFor(() => expect(html.current).toContain('https://files.test/logo'))
	const before = rewrites()

	act(() =>
		cloud.artifacts.put(cloud.artifact('palette', 'design', 'tokens/img/palette.png', { last_updated_at: 2n })),
	)
	await new Promise((resolve) => setTimeout(resolve, 50))
	expect(rewrites()).toBe(before)

	act(() => cloud.artifacts.put(cloud.artifact('logo', 'design', 'tokens/img/logo.png', { last_updated_at: 2n })))
	await waitFor(() => expect(rewrites()).toBe(before + 1))
})
