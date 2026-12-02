import { apiQueryStream } from '@/effect-ui/query.ui'

import type { MetricsRange } from './range'

// `useStageSpendTrend(range)` as a Stream of the query result (Model field `opaque<QueryObserverResult<Data>>()`). Per-bucket spend by RPI stage backing StageSpendCard. Takes no filters.
//   Subscription.make('name', [...primitive keys], () => stageSpendTrendStream(range).pipe(Stream.map(toMessage)))
export const stageSpendTrendStream = (range: MetricsRange) =>
	apiQueryStream((api) =>
		api.queryClient.metrics.stageSpendTrend.queryOptions({
			input: { ...range, timezoneOffset: new Date().getTimezoneOffset() },
		}),
	)
