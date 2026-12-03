import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Stream } from 'effect'

import type { GitHubRepositoryOption } from '@/components/GitHubRepositoryPicker.ui'
import { apiQueryStream } from '@/effect-ui/query.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import type { deriveTicketAutoFetch } from '@/hooks/useTicketAutoFetch'
import { parseLinearIssueInput } from '@/lib/linear-issue-input'
import { generatePrefixedTaskSlug, generateTaskSlug } from '@/lib/task-slug'
import type { LauncherV3TicketAttachment } from '@/modules/launcher-v3/launcher-v3-form'
import { ticketArtifactFileName } from '@/modules/launcher-v3/launcher-v3-launch'

/** An issue the task starts from, shaped as the standard launcher's so the server imports it the same way. */
export type Ticket = LauncherV3TicketAttachment
export type TicketProvider = Ticket['provider']

export const PROVIDER_NAMES: Record<TicketProvider, string> = { linear: 'Linear', jira: 'Jira', github: 'GitHub' }

export type Preview = { ticket: Ticket | null; error: string | null; loading: boolean }

/** A Jira key from `ABC-123` or a `…/browse/ABC-123` link. */
export function parseJiraKey(input: string): string | null {
	const key = input.trim().match(/(?:^|\/browse\/)([A-Z][A-Z0-9]+-\d+)\/?$/i)?.[1]
	return key ? key.toUpperCase() : null
}

export function githubTicket(
	issue: { issueNumber: number; title: string; url: string; repository: { fullName: string } },
	repository: NonNullable<Ticket['githubRepository']>,
): Ticket {
	const { fullName } = issue.repository
	return {
		provider: 'github',
		ticketId: String(issue.issueNumber),
		name: `[${fullName}#${issue.issueNumber}] ${issue.title}`,
		slug: generatePrefixedTaskSlug(
			`${fullName.replace('/', '-')}-${issue.issueNumber}-`.toLowerCase(),
			issue.title,
		),
		url: issue.url,
		githubRepository: repository,
	}
}

/** `owner/name` for a GitHub project repository, from its `github.com/owner/name` identity. */
export function githubFullName(repositoryIdentity: string | undefined): string | null {
	return repositoryIdentity?.startsWith('github.com/') ? repositoryIdentity.slice('github.com/'.length) : null
}

/** The task fields that tell the server which issue to import. */
export function ticketFields(ticket: Ticket | null) {
	if (!ticket) return {}
	const repository = ticket.githubRepository
	return {
		ticketProvider: ticket.provider,
		ticketId: ticket.ticketId,
		ticketUrl: ticket.url ?? undefined,
		githubConnectionId: repository?.connectionId,
		ticketRepositoryId: repository?.repositoryId,
		ticketRepositoryFullName: repository?.fullName,
	}
}

/** How the issue reads in copy: `ENG-123`, or `acme/app#42` for GitHub. */
export function ticketLabel(ticket: Ticket): string {
	return ticket.githubRepository ? `${ticket.githubRepository.fullName}#${ticket.ticketId}` : ticket.ticketId
}

/** The first prompt: what you typed, then a pointer to the imported issue so the agent reads it. */
export function withTicket(text: string, slug: string, ticket: Ticket | null): string {
	if (!ticket) return text
	const reference = `@.humanlayer/tasks/${slug}/${ticketArtifactFileName(ticket)}`
	return text.trim() ? `${text}\n\nSee ${reference}` : `Work on ${ticketLabel(ticket)}. See ${reference}`
}

/**
 * - `connected`: issues can come from this provider.
 * - `disconnected`: the organization has to connect it first.
 * - `not-set-up`: this deployment has no keys for it, so connecting cannot work.
 */
export type IssueSourceState = 'connected' | 'disconnected' | 'not-set-up'

export function issueSourceState({
	configured,
	connected,
}: {
	configured: boolean
	connected: boolean
}): IssueSourceState {
	if (!configured) {
		return 'not-set-up'
	}
	return connected ? 'connected' : 'disconnected'
}

const CONFIGURED_FIELDS = {
	linear: 'linearConfigured',
	jira: 'jiraConfigured',
	github: 'githubConfigured',
} as const satisfies Record<TicketProvider, keyof ReturnType<typeof useSettingsStore.getState>>

const issueSourceConnectedStream = (provider: TicketProvider, configured: boolean): Stream.Stream<boolean> => {
	if (provider === 'github') {
		return apiQueryStream((api) => ({
			...api.queryClient.integrations.github.listConnections.queryOptions({
				input: {},
				context: { silent: true },
			}),
			enabled: configured,
		})).pipe(Stream.map((github) => (github.data ? github.data.connections.length > 0 : true)))
	}
	return zustandStream(useSettingsStore, (state) =>
		provider === 'linear'
			? state.linearEnabled && !state.linearNeedsReauth
			: state.jiraEnabled && !state.jiraNeedsReauth,
	)
}

// `useIssueSourceState(provider)` as a Stream: whether issues can come from `provider`, it needs connecting first, or
// this deployment lacks it. GitHub counts as connected once the organization has any installation, and, until the
// answer is in, it reads as connected so the menu doesn't flicker.
//   Subscription.make('issue-source', [provider], ([provider]) =>
//     issueSourceStateStream(provider).pipe(Stream.map((state) => Message.ChangedState({ state }))))
// The Model starts at `'connected'`, the value the hook returned before the answer was in.
export const issueSourceStateStream = (provider: TicketProvider): Stream.Stream<IssueSourceState> =>
	zustandStream(useSettingsStore, (state) => state[CONFIGURED_FIELDS[provider]]).pipe(
		Stream.switchMap((configured) =>
			issueSourceConnectedStream(provider, configured).pipe(
				Stream.map((connected) => issueSourceState({ configured, connected })),
			),
		),
	)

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
