import { Stream } from 'effect'

import { apiQueryStream } from '@/app/query'
import { parseLinearIssueInput } from '@/lib/linear-issue-input'
import { generatePrefixedTaskSlug } from '@/lib/task-slug'
import { getTicketLookupError } from '@/lib/ticket-lookup-error'

export function isPlausibleJiraKey(key: string): boolean {
	return /^[A-Z][A-Z0-9]+-\d+$/i.test(key)
}

type LinearMetadataResult = {
	data: { branch?: string | null; identifier: string; title: string; url?: string | null } | undefined
	error: unknown
	isFetching: boolean
}
type JiraIssueResult = {
	data: { summary: string; url?: string | null } | undefined
	error: unknown
	isFetching: boolean
}

/** Derives the form values from the two ticket queries. */
export function deriveTicketAutoFetch({
	watchedMode,
	trimmedJiraId,
	linearMetadata,
	jiraIssue,
}: {
	watchedMode: string
	trimmedJiraId: string
	linearMetadata: LinearMetadataResult
	jiraIssue: JiraIssueResult
}) {
	// Derive Linear slug from metadata
	const linearSlug = linearMetadata.data
		? (() => {
				const rawBranch = linearMetadata.data.branch
				if (rawBranch) {
					return rawBranch.includes('/') ? rawBranch.split('/').slice(1).join('/') : rawBranch
				}
				return linearMetadata.data.identifier.toLowerCase()
			})()
		: null

	// Derive Linear display name
	const linearName = linearMetadata.data ? `[${linearMetadata.data.identifier}] ${linearMetadata.data.title}` : null

	// Derive Jira values
	const jiraName = jiraIssue.data ? `[${trimmedJiraId.toUpperCase()}] ${jiraIssue.data.summary}` : null

	const jiraSlug = jiraIssue.data
		? generatePrefixedTaskSlug(`${trimmedJiraId.toLowerCase()}-`, jiraIssue.data.summary)
		: null

	const linearLookupError = watchedMode === 'linear' ? getTicketLookupError(linearMetadata.error) : null
	const jiraLookupError = watchedMode === 'jira' ? getTicketLookupError(jiraIssue.error) : null

	return {
		// Loading states
		isFetchingTicket: linearMetadata.isFetching,
		isFetchingJiraTicket: jiraIssue.isFetching,

		// Linear derived data
		linearName,
		linearSlug,
		linearTicketUrl: linearMetadata.data?.url ?? null,
		linearLookupError,

		// Jira derived data
		jiraName,
		jiraSlug,
		jiraTicketUrl: jiraIssue.data?.url ?? null,
		jiraLookupError,
	}
}

// `useTicketAutoFetch(input)` as a Stream of its derived values; key the Subscription on the three primitives.
//   Subscription.make('ticket', [mode, ticketId, jiraId], ([watchedMode, debouncedTicketId, debouncedJiraTicketId]) =>
//     ticketAutoFetchStream({ watchedMode, debouncedTicketId, debouncedJiraTicketId }).pipe(Stream.map(toMessage)))
export const ticketAutoFetchStream = ({
	watchedMode,
	debouncedTicketId,
	debouncedJiraTicketId,
}: {
	watchedMode: string
	debouncedTicketId: string
	debouncedJiraTicketId: string
}) => {
	const parsedLinearInput = parseLinearIssueInput(debouncedTicketId ?? '')
	const normalizedLinearId = parsedLinearInput.ok ? parsedLinearInput.issueId : ''
	const trimmedJiraId = debouncedJiraTicketId?.trim() ?? ''

	const linearMetadata = apiQueryStream(({ queryClient: api }) => ({
		...api.integrations.linear.getIssueMetadata.queryOptions({
			input: { issueId: normalizedLinearId },
			context: { silent: true },
		}),
		enabled: watchedMode === 'linear' && parsedLinearInput.ok,
	}))

	const jiraIssue = apiQueryStream(({ queryClient: api }) => ({
		...api.integrations.jira.getIssue.queryOptions({
			input: { issueKey: trimmedJiraId },
			context: { silent: true },
		}),
		enabled: watchedMode === 'jira' && isPlausibleJiraKey(trimmedJiraId),
	}))

	return Stream.zipLatest(linearMetadata, jiraIssue).pipe(
		Stream.map(([linear, jira]) =>
			deriveTicketAutoFetch({ watchedMode, trimmedJiraId, linearMetadata: linear, jiraIssue: jira }),
		),
	)
}
