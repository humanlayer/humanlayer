import { describe, expect, it } from 'vitest'

import { generatePrefixedTaskSlug, TASK_SLUG_MAX_LENGTH } from '@/lib/task-slug'
import {
	githubFullName,
	githubTicketPreviewOf,
	type GitHubTicketSource,
	issueSourceState,
	parseJiraKey,
	type Ticket,
	ticketFields,
	ticketPreviewFetchKeys,
	ticketPreviewOf,
	withTicket,
} from '@/minimalist/lib/tickets'

describe('parseJiraKey', () => {
	it('reads a key or a browse link', () => {
		expect(parseJiraKey('abc-12')).toBe('ABC-12')
		expect(parseJiraKey('https://acme.atlassian.net/browse/OPS-7')).toBe('OPS-7')
		expect(parseJiraKey('fix OPS-7')).toBeNull()
	})
})

const ticket: Ticket = {
	provider: 'linear',
	ticketId: 'ENG-9',
	name: '[ENG-9] Fix',
	slug: 'eng-9-fix',
	url: null,
	githubRepository: null,
}
const issue: Ticket = {
	provider: 'github',
	ticketId: '42',
	name: '[acme/app#42] Fix',
	slug: 'acme-app-42-fix',
	url: 'https://github.com/acme/app/issues/42',
	githubRepository: {
		connectionId: 'c1',
		repositoryId: '7',
		fullName: 'acme/app',
		accountLogin: 'acme',
		private: false,
		archived: false,
	},
}

describe('withTicket', () => {
	it('points the agent at the imported issue', () => {
		expect(withTicket('Keep it small', 'eng-9-fix', ticket)).toBe(
			'Keep it small\n\nSee @.humanlayer/tasks/eng-9-fix/ENG-9.md',
		)
		expect(withTicket('', 'eng-9-fix', ticket)).toBe('Work on ENG-9. See @.humanlayer/tasks/eng-9-fix/ENG-9.md')
		expect(withTicket('Hi', 'x', null)).toBe('Hi')
	})

	it('names a GitHub issue by repository and number', () => {
		expect(withTicket('', 'acme-app-42-fix', issue)).toBe(
			'Work on acme/app#42. See @.humanlayer/tasks/acme-app-42-fix/acme-app-42.md',
		)
	})
})

describe('GitHub ticket slug length', () => {
	it('keeps the slug within the server limit for a long issue title', () => {
		const longTitle =
			'implement comprehensive end to end testing framework for all microservices across the platform with full coverage'
		const fullName = 'my-organization/my-repository'
		const issueNumber = 42
		const slug = generatePrefixedTaskSlug(`${fullName.replace('/', '-')}-${issueNumber}-`.toLowerCase(), longTitle)
		expect(slug.length).toBeLessThanOrEqual(TASK_SLUG_MAX_LENGTH)
		expect(slug).toMatch(/^my-organization-my-repository-42-/)
		expect(slug).not.toMatch(/-$/)
	})
})

describe('ticketFields', () => {
	it('sends the repository only for GitHub issues', () => {
		expect(ticketFields(null)).toEqual({})
		expect(ticketFields(ticket)).toMatchObject({ ticketProvider: 'linear', githubConnectionId: undefined })
		expect(ticketFields(issue)).toMatchObject({
			ticketProvider: 'github',
			ticketId: '42',
			githubConnectionId: 'c1',
			ticketRepositoryId: '7',
			ticketRepositoryFullName: 'acme/app',
		})
	})

	it('reads owner/name from a GitHub project identity', () => {
		expect(githubFullName('github.com/acme/app')).toBe('acme/app')
		expect(githubFullName('gitlab.com/acme/app')).toBeNull()
		expect(githubFullName(undefined)).toBeNull()
	})
})

describe('issueSourceState', () => {
	it('reads as not set up when the deployment lacks the keys, connected or not', () => {
		expect(issueSourceState({ configured: false, connected: true })).toBe('not-set-up')
		expect(issueSourceState({ configured: false, connected: false })).toBe('not-set-up')
	})

	it('otherwise follows the connection', () => {
		expect(issueSourceState({ configured: true, connected: true })).toBe('connected')
		expect(issueSourceState({ configured: true, connected: false })).toBe('disconnected')
	})
})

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
