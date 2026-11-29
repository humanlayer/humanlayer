import type { QueryObserverResult } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'

import type { RepositoryDiscoveryResult } from './useRepositoryDiscovery'
import { type RepositoryDiscoveryQuery, repositoryDiscoveryState } from './useRepositoryDiscovery.ui'

const ok: RepositoryDiscoveryResult = { status: 'ok', repositories: [] }

const queryOf = (
	directory: string,
	result: { isPending?: boolean; isError?: boolean; data?: RepositoryDiscoveryResult },
): RepositoryDiscoveryQuery => ({
	directory,
	// SAFETY: the derivation reads only `isPending`, `isError` and `data` of a result.
	query: { isPending: false, isError: false, ...result } as QueryObserverResult<RepositoryDiscoveryResult>,
})

describe('repositoryDiscoveryState', () => {
	it('is idle for an empty directory', () => {
		expect(repositoryDiscoveryState({ directory: '', debouncedDirectory: '', query: undefined })).toEqual({
			result: undefined,
			isChecking: false,
		})
	})

	it('is checking while the debounce has not caught up with the typed directory', () => {
		const state = repositoryDiscoveryState({
			directory: '/repos/a',
			debouncedDirectory: '/repos',
			query: queryOf('/repos', { data: ok }),
		})
		expect(state).toEqual({ result: undefined, isChecking: true })
	})

	it('is checking until the query for the current directory has a result', () => {
		expect(
			repositoryDiscoveryState({ directory: '/repos', debouncedDirectory: '/repos', query: undefined })
				.isChecking,
		).toBe(true)
		expect(
			repositoryDiscoveryState({
				directory: '/repos',
				debouncedDirectory: '/repos',
				query: queryOf('/repos', { isPending: true }),
			}).isChecking,
		).toBe(true)
	})

	it('ignores the result of another directory', () => {
		const state = repositoryDiscoveryState({
			directory: '/repos',
			debouncedDirectory: '/repos',
			query: queryOf('/elsewhere', { data: ok }),
		})
		expect(state).toEqual({ result: undefined, isChecking: true })
	})

	it('returns the result once settled, ignoring surrounding spaces', () => {
		const state = repositoryDiscoveryState({
			directory: ' /repos ',
			debouncedDirectory: '/repos',
			query: queryOf('/repos', { data: ok }),
		})
		expect(state).toEqual({ result: ok, isChecking: false })
	})

	it('reports a failed query as an invalid directory', () => {
		const state = repositoryDiscoveryState({
			directory: '/repos',
			debouncedDirectory: '/repos',
			query: queryOf('/repos', { isError: true }),
		})
		expect(state).toEqual({
			result: {
				status: 'invalid',
				message: 'Could not search this directory. Check that it is accessible on this computer.',
			},
			isChecking: false,
		})
	})
})
