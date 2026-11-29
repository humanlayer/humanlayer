import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Stream } from 'effect'

import type { GitHubRepositoryOption } from '@/components/GitHubRepositoryPicker'
import { apiQueryStream } from '@/effect-ui/query.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import type { deriveTicketAutoFetch } from '@/hooks/useTicketAutoFetch'
import { parseLinearIssueInput } from '@/lib/linear-issue-input'
import { generateTaskSlug } from '@/lib/task-slug'

import { githubTicket, PROVIDER_NAMES, parseJiraKey, type Preview, type TicketProvider } from './tickets'

// `useIssueSourceConnected(provider)` as a Stream of the boolean. GitHub counts as connected once the organization has
// any installation, and, until the answer is in, it reads as connected so the menu doesn't flicker.
//   Subscription.make('issue-source', [provider], ([provider]) =>
//     issueSourceConnectedStream(provider).pipe(Stream.map((connected) => Message.ChangedConnected({ connected }))))
// The Model starts at `true`, the value the hook returned before the answer was in.
export const issueSourceConnectedStream = (provider: TicketProvider): Stream.Stream<boolean> => {
	if (provider === 'github') {
		return apiQueryStream((api) => ({
			...api.queryClient.integrations.github.listConnections.queryOptions({
				input: {},
				context: { silent: true },
			}),
			enabled: true,
		})).pipe(Stream.map((github) => (github.data ? github.data.connections.length > 0 : true)))
	}
	return zustandStream(useSettingsStore, (state) =>
		provider === 'linear'
			? state.linearEnabled && !state.linearNeedsReauth
			: state.jiraEnabled && !state.jiraNeedsReauth,
	)
}

// `useTicketPreview(provider, input)` and `useGitHubTicketPreview`'s `useDebounce(input, 300)`: the Model holds the
// debounced input, starting at the initial `input`, and a Subscription keyed on `input` moves it, as
// `debouncedIssueInputStream(input)` (useGitHubIssuePreviewSource.ui) does for the GitHub hook.

// What `useTicketAutoFetch` is asked for the debounced input: key its Subscription on these three primitives.
//   Subscription.make('ticket', [watchedMode, debouncedTicketId, debouncedJiraTicketId], ([watchedMode, a, b]) =>
//     ticketAutoFetchStream({ watchedMode, debouncedTicketId: a, debouncedJiraTicketId: b }).pipe(Stream.map(ChangedFetched)))
// (`ticketAutoFetchStream` is in useTicketAutoFetch.ui.) The Model field holds `opaque<TicketFetched>()`, starting from
// the derivation of two disabled queries.
export const ticketPreviewFetchKeys = (provider: 'linear' | 'jira', debounced: string) => {
	const jiraKey = parseJiraKey(debounced) ?? ''
	return {
		watchedMode: provider,
		debouncedTicketId: provider === 'linear' ? debounced : '',
		debouncedJiraTicketId: provider === 'jira' ? jiraKey : '',
	}
}

export type TicketFetched = ReturnType<typeof deriveTicketAutoFetch>

// The rest of `useTicketPreview`: the issue an ID or link points at, from what the typed `input`, its `debounced` copy and
// the two lookups say.
export const ticketPreviewOf = (input: {
	readonly provider: 'linear' | 'jira'
	readonly input: string
	readonly debounced: string
	readonly fetched: TicketFetched
}): Preview => {
	const { provider, debounced, fetched } = input
	const jiraKey = parseJiraKey(debounced) ?? ''
	const typing = input.input !== debounced
	const linear = provider === 'linear' ? parseLinearIssueInput(debounced) : null
	let id = jiraKey
	if (linear) {
		id = linear.ok ? linear.issueId.toUpperCase() : ''
	}
	const name = provider === 'linear' ? fetched.linearName : fetched.jiraName
	const loading = typing || (provider === 'linear' ? fetched.isFetchingTicket : fetched.isFetchingJiraTicket)
	if (!debounced.trim() || typing) {
		return { ticket: null, error: null, loading }
	}
	if (!id) {
		return { ticket: null, error: `Enter a ${PROVIDER_NAMES[provider]} issue ID or link`, loading }
	}
	if (!name) {
		const lookup = provider === 'linear' ? fetched.linearLookupError : fetched.jiraLookupError
		const error = loading ? null : (lookup?.message ?? `Could not find ${id}. Check the ID and try again.`)
		return { ticket: null, error, loading }
	}
	const slug = provider === 'linear' ? fetched.linearSlug : fetched.jiraSlug
	const url = provider === 'linear' ? fetched.linearTicketUrl : fetched.jiraTicketUrl
	return {
		ticket: { provider, ticketId: id, name, slug: slug ?? generateTaskSlug(name), url, githubRepository: null },
		error: null,
		loading,
	}
}

// What `useGitHubIssuePreviewSource` returned and `useGitHubTicketPreview` reads of it, from the source's port.
export interface GitHubTicketSource {
	readonly preview: Parameters<typeof githubTicket>[0] | null
	readonly selectedRepository: GitHubRepositoryOption | null
	readonly repositories: ReadonlyArray<GitHubRepositoryOption>
	readonly isLoadingRepositories: boolean
	readonly isFetchingPreview: boolean
	readonly disabledReason: string | null
	readonly inputError: string | null
}

/**
 * The rest of `useGitHubTicketPreview`: a GitHub issue by number in the chosen repository, or by link. `settled` is whether
 * the debounced input has caught up with `input`. Its `selectRepository` and `change` are the source port's
 * (`rememberRepositoryKey` with the model write, and `changeGitHubIssueInput`), with the project's repository as the
 * source's `preferredRepositoryFullName` and `enabled: true`.
 */
export const githubTicketPreviewOf = (input: {
	readonly source: GitHubTicketSource
	readonly input: string
	readonly settled: boolean
}) => {
	const { source, settled } = input
	const repository = source.selectedRepository
	const preview: Preview = {
		ticket: source.preview && repository ? githubTicket(source.preview, repository) : null,
		error: source.isLoadingRepositories
			? null
			: (source.disabledReason ?? (input.input.trim() && settled ? source.inputError : null)),
		loading: source.isLoadingRepositories || source.isFetchingPreview || (input.input.trim() !== '' && !settled),
	}
	return {
		preview,
		repositories: source.repositories.filter((option) => !option.archived),
		repository,
	}
}
