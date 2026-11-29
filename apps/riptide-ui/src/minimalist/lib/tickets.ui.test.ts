import { expect, it } from 'vitest'

import { githubTicketPreviewOf, type GitHubTicketSource, ticketPreviewFetchKeys, ticketPreviewOf } from './tickets.ui'

const idle = {
	isFetchingTicket: false,
	isFetchingJiraTicket: false,
	linearName: null,
	linearSlug: null,
	linearTicketUrl: null,
	linearLookupError: null,
	jiraName: null,
	jiraSlug: null,
	jiraTicketUrl: null,
	jiraLookupError: null,
}

it('asks only the lookup of the chosen provider', () => {
	expect(ticketPreviewFetchKeys('linear', 'ENG-1')).toEqual({
		watchedMode: 'linear',
		debouncedTicketId: 'ENG-1',
		debouncedJiraTicketId: '',
	})
	expect(ticketPreviewFetchKeys('jira', 'https://x.atlassian.net/browse/abc-12')).toEqual({
		watchedMode: 'jira',
		debouncedTicketId: '',
		debouncedJiraTicketId: 'ABC-12',
	})
})

it('shows nothing while typing or empty, an error for an unreadable ID, and the ticket once found', () => {
	const base = { provider: 'linear', fetched: idle } as const
	expect(ticketPreviewOf({ ...base, input: '', debounced: '' })).toEqual({
		ticket: null,
		error: null,
		loading: false,
	})
	expect(ticketPreviewOf({ ...base, input: 'ENG-12', debounced: 'ENG-1' })).toEqual({
		ticket: null,
		error: null,
		loading: true,
	})
	expect(ticketPreviewOf({ ...base, input: 'not an id', debounced: 'not an id' }).error).toBe(
		'Enter a Linear issue ID or link',
	)
	expect(ticketPreviewOf({ ...base, input: 'ENG-1', debounced: 'ENG-1' }).error).toBe(
		'Could not find ENG-1. Check the ID and try again.',
	)
	const found = ticketPreviewOf({
		...base,
		input: 'eng-1',
		debounced: 'eng-1',
		fetched: {
			...idle,
			linearName: '[ENG-1] Fix it',
			linearSlug: 'fix-it',
			linearTicketUrl: 'https://linear.app/x',
		},
	})
	expect(found.ticket).toEqual({
		provider: 'linear',
		ticketId: 'ENG-1',
		name: '[ENG-1] Fix it',
		slug: 'fix-it',
		url: 'https://linear.app/x',
		githubRepository: null,
	})
})

it('previews a GitHub issue in the chosen repository and hides archived ones', () => {
	const repository = {
		connectionId: 'c1',
		repositoryId: 'r1',
		fullName: 'acme/app',
		accountLogin: 'acme',
		private: false,
		archived: false,
	}
	const source: GitHubTicketSource = {
		preview: {
			issueNumber: 42,
			title: 'Crash on save',
			url: 'https://github.com/acme/app/issues/42',
			repository: { fullName: 'acme/app' },
		},
		selectedRepository: repository,
		repositories: [repository, { ...repository, repositoryId: 'r2', fullName: 'acme/old', archived: true }],
		isLoadingRepositories: false,
		isFetchingPreview: false,
		disabledReason: null,
		inputError: null,
	}
	const result = githubTicketPreviewOf({ source, input: '42', settled: true })
	expect(result.preview.ticket?.name).toBe('[acme/app#42] Crash on save')
	expect(result.preview.ticket?.ticketId).toBe('42')
	expect(result.preview.loading).toBe(false)
	expect(result.repositories.map((option) => option.fullName)).toEqual(['acme/app'])
	expect(githubTicketPreviewOf({ source, input: '42', settled: false }).preview.loading).toBe(true)
	expect(
		githubTicketPreviewOf({ source: { ...source, inputError: 'Enter an issue number' }, input: 'x', settled: true })
			.preview.error,
	).toBe('Enter an issue number')
})
