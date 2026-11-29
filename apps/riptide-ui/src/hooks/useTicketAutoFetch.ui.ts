import { Stream } from 'effect'

import { apiQueryStream } from '@/effect-ui/query.ui'
import { parseLinearIssueInput } from '@/lib/linear-issue-input'

import { deriveTicketAutoFetch, isPlausibleJiraKey } from './useTicketAutoFetch'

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
