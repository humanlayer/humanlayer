import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { expect, it, vi } from 'vitest'

import { useRepositoryDirectoryPreview } from '@/hooks/use-repository-directory-preview'
import { validateDirectoryExists } from '@/integrations/tauri/filesystem'

vi.mock('@/integrations/tauri/filesystem', () => ({ validateDirectoryExists: vi.fn() }))

it('previews the same nested paths locally and remotely but checks only the local host', async () => {
	const placement = {
		repositoryDirectory: '/creator',
		repositories: [
			{ localPath: '.', creatorPath: '/creator/services/api', relativePath: 'services/api', primary: true },
			{
				localPath: '../../clients/web',
				creatorPath: '/creator/clients/web',
				relativePath: 'clients/web',
				primary: false,
			},
		],
	}
	const paths = ['/checkouts/services/api', '/checkouts/clients/web']
	const validate = vi.mocked(validateDirectoryExists)
	validate.mockImplementation(async (path) => ({ valid: path === paths[0] }))
	const client = new QueryClient()
	const { result, rerender } = renderHook(
		(isColocated) =>
			useRepositoryDirectoryPreview(
				placement,
				'/checkouts',
				false,
				isColocated ? 'local' : 'remote',
				isColocated,
				true,
			),
		{
			initialProps: false,
			wrapper: ({ children }: { children: ReactNode }) => (
				<QueryClientProvider client={client}>{children}</QueryClientProvider>
			),
		},
	)
	expect(result.current.expectedPaths).toEqual(paths)
	expect(result.current.checksQuery.fetchStatus).toBe('idle')
	expect(validate).not.toHaveBeenCalled()
	rerender(true)
	await waitFor(() => expect(result.current.hasUnavailableRepositories).toBe(true))
	expect(validate.mock.calls).toEqual(paths.map((path) => [path]))
	expect(result.current.expectedPaths).toEqual(paths)
})
