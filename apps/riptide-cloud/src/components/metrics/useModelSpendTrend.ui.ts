import { apiQueryStream } from '@/effect-ui/query.ui'

import type { MetricsRange } from './range'

// `useModelSpendTrend(range)` as a Stream of the query result (Model field `opaque<QueryObserverResult<Data>>()`). Per-bucket spend by model backing ModelSpendCard. Takes no filters.
//   Subscription.make('name', [...primitive keys], () => modelSpendTrendStream(range).pipe(Stream.map(toMessage)))
export const modelSpendTrendStream = (range: MetricsRange) =>
	apiQueryStream((api) =>
		api.queryClient.metrics.modelSpendTrend.queryOptions({
			input: { ...range, timezoneOffset: new Date().getTimezoneOffset() },
		}),
	)
