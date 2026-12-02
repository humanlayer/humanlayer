import { apiQueryStream } from '@/effect-ui/query.ui'

import type { MetricsRange } from './range'

// `useModeSpendTrend(range)` as a Stream of the query result (Model field `opaque<QueryObserverResult<Data>>()`). Per-bucket spend by workflow mode backing ModeSpendCard.
//   Subscription.make('name', [...primitive keys], () => modeSpendTrendStream(range).pipe(Stream.map(toMessage)))
export const modeSpendTrendStream = (range: MetricsRange) =>
	apiQueryStream((api) =>
		api.queryClient.metrics.modeSpendTrend.queryOptions({
			input: { ...range, timezoneOffset: new Date().getTimezoneOffset() },
		}),
	)
