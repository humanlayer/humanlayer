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
