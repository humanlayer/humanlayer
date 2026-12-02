import { apiQueryStream } from '@/effect-ui/query.ui'

import type { MetricsRange } from './range'

// `useUserStageSpend(range)` as a Stream of the query result (Model field `opaque<QueryObserverResult<Data>>()`). Per-person spend by stage. Takes the page range and no filters.
//   Subscription.make('name', [...primitive keys], () => userStageSpendStream(range).pipe(Stream.map(toMessage)))
export const userStageSpendStream = (range: MetricsRange) =>
	apiQueryStream((api) =>
		api.queryClient.metrics.userStageSpend.queryOptions({
			input: { ...range, timezoneOffset: new Date().getTimezoneOffset() },
		}),
	)

// `useUserModeSpend(range)` as a Stream of the query result (Model field `opaque<QueryObserverResult<Data>>()`). Per-person spend by mode. Takes the page range and no filters.
export const userModeSpendStream = (range: MetricsRange) =>
	apiQueryStream((api) =>
		api.queryClient.metrics.userModeSpend.queryOptions({
			input: { ...range, timezoneOffset: new Date().getTimezoneOffset() },
		}),
	)
