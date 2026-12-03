import { apiQueryStream } from '@/app/query'

import type { MetricsRange } from './range'

// `useAgentCommitsByRepo(range)` as a Stream of the query result (Model field `opaque<QueryObserverResult<Data>>()`). Per-repo HumanLayer commit counts backing AgentCommitsByRepoCard. Takes no filters.
//   Subscription.make('name', [...primitive keys], () => agentCommitsByRepoStream(range).pipe(Stream.map(toMessage)))
export const agentCommitsByRepoStream = (range: MetricsRange) =>
	apiQueryStream((api) =>
		api.queryClient.metrics.agentCommitsByRepo.queryOptions({
			input: { ...range, timezoneOffset: new Date().getTimezoneOffset() },
		}),
	)
