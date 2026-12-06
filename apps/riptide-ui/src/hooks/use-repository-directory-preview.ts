import { joinPortablePath, type RepositoryPlacement } from '@humanlayer/db/utils/repository-directory'
import { useQuery } from '@tanstack/react-query'
import { useDebounce } from '@uidotdev/usehooks'
import { useMemo } from 'react'

import { validateDirectoryExists } from '@/integrations/tauri/filesystem'

type RepositoryCheck = { path: string; valid: boolean; error?: string }

export function repositoryName(path: string): string {
	return path.replaceAll('\\', '/').split('/').filter(Boolean).at(-1) ?? path
}

/** Preview the checkout paths without changing the directory sent to launch. */
export function useRepositoryDirectoryPreview(
	placement: RepositoryPlacement,
	normalizedDirectory: string,
	isSingleRepository: boolean,
	hostId: string,
	isColocated: boolean,
	open: boolean,
) {
	const expectedPaths = useMemo(() => {
		if (!normalizedDirectory) return placement.repositories.map(() => '')
		if (isSingleRepository) {
			const repository = placement.repositories[0]
			if (!repository) return ['']
			const expectedName = repositoryName(repository.creatorPath)
			const selectedName = repositoryName(normalizedDirectory)
			return [
				selectedName === expectedName
					? normalizedDirectory
					: joinPortablePath(normalizedDirectory, expectedName),
			]
		}
		return placement.repositories.map((repository) =>
			joinPortablePath(normalizedDirectory, repository.relativePath),
		)
	}, [isSingleRepository, normalizedDirectory, placement.repositories])
	const debouncedExpectedPaths = useDebounce(expectedPaths, 300)
	const checksEnabled = open && isColocated && debouncedExpectedPaths.every(Boolean)
	const checksQuery = useQuery({
		queryKey: ['repository-location-checks', hostId, debouncedExpectedPaths],
		queryFn: async (): Promise<RepositoryCheck[]> =>
			Promise.all(
				debouncedExpectedPaths.map(async (path) => {
					const result = await validateDirectoryExists(path)
					const check: RepositoryCheck = { path, valid: result.valid }
					if (result.error) check.error = result.error
					return check
				}),
			),
		enabled: checksEnabled,
		staleTime: 0,
		retry: false,
	})
	const checksMatchCurrentInput =
		debouncedExpectedPaths.length === expectedPaths.length &&
		debouncedExpectedPaths.every((path, index) => path === expectedPaths[index])
	const isChecking =
		isColocated &&
		Boolean(normalizedDirectory) &&
		(!checksMatchCurrentInput || checksQuery.isFetching || checksQuery.data === undefined)
	const hasUnavailableRepositories =
		isColocated &&
		checksMatchCurrentInput &&
		!isChecking &&
		expectedPaths.some((path) => checksQuery.data?.find((candidate) => candidate.path === path)?.valid === false)
	return { expectedPaths, checksQuery, isChecking, hasUnavailableRepositories }
}
