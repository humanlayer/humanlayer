import { apiQueryStream } from '@/effect-ui/query.ui'

import type { MetricsRange } from './range'

// `useUnitCostTrend(range)` as a Stream of the query result (Model field `opaque<QueryObserverResult<Data>>()`). Per-bucket spend plus all three unit-cost denominators backing UnitCostTrendCard. Takes no filters.
//   Subscription.make('name', [...primitive keys], () => unitCostTrendStream(range).pipe(Stream.map(toMessage)))
export const unitCostTrendStream = (range: MetricsRange) =>
	apiQueryStream((api) =>
		api.queryClient.metrics.unitCostTrend.queryOptions({
			input: { ...range, timezoneOffset: new Date().getTimezoneOffset() },
		}),
	)
