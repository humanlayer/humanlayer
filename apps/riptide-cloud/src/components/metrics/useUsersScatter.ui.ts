import { apiQueryStream } from '@/effect-ui/query.ui'

import type { ScatterFilters } from './filters'
import type { MetricsRange } from './range'

// `useUsersScatter(range, filters)` as a Stream of the query result (Model field `opaque<QueryObserverResult<Data>>()`). Per-user cost/LOC/commit/PR aggregates for the lens KPI cards and the hero scatter. An empty or omitted filter array means no filter on that dimension. Key the Subscription on the range and the joined filters.
//   Subscription.make('name', [...primitive keys], () => usersScatterStream(range, filters).pipe(Stream.map(toMessage)))
export const usersScatterStream = (range: MetricsRange, filters: ScatterFilters = {}) =>
	apiQueryStream((api) =>
		api.queryClient.metrics.usersScatter.queryOptions({
			input: {
				...range,
				timezoneOffset: new Date().getTimezoneOffset(),
				models: filters.models && filters.models.length > 0 ? filters.models : undefined,
				agents: filters.agents && filters.agents.length > 0 ? filters.agents : undefined,
				repos: filters.repos && filters.repos.length > 0 ? filters.repos : undefined,
			},
		}),
	)
