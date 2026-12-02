import { apiQueryStream } from '@/effect-ui/query.ui'

import type { MetricsRange } from './range'

// `useTaskFanOut(range, enabled)` as a Stream of the query result (Model field `opaque<QueryObserverResult<Data>>()`). Tasks bucketed by contributors, coding agents and models per task. Declare the Subscription only while its lens is shown, or pass `enabled` false: a hidden lens must not query.
//   Subscription.make('name', [...primitive keys], () => taskFanOutStream(range, enabled).pipe(Stream.map(toMessage)))
export const taskFanOutStream = (range: MetricsRange, enabled = true) =>
	apiQueryStream((api) =>
		api.queryClient.metrics.taskFanOut.queryOptions({
			input: { ...range, timezoneOffset: new Date().getTimezoneOffset() },
			enabled,
		}),
	)
