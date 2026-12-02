import { apiQueryStream } from '@/effect-ui/query.ui'

import type { MetricsRange } from './range'

// `useCostPerKlocByModel(range)` as a Stream of the query result (Model field `opaque<QueryObserverResult<Data>>()`). Per-bucket per-model cost/kLOC cells and coverage backing CostPerKlocByModelCard. Takes no filters.
//   Subscription.make('name', [...primitive keys], () => costPerKlocByModelStream(range).pipe(Stream.map(toMessage)))
export const costPerKlocByModelStream = (range: MetricsRange) =>
	apiQueryStream((api) =>
		api.queryClient.metrics.costPerKlocByModel.queryOptions({
			input: { ...range, timezoneOffset: new Date().getTimezoneOffset() },
		}),
	)
