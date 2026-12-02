import { apiQueryStream } from '@/effect-ui/query.ui'

// `useRangeOverview()` as a Stream of the query result (Model field `opaque<QueryObserverResult<Data>>()`). Daily spend across the whole strip. Takes NO range: one query per page load, reused by every brush drag.
//   Subscription.make('name', [...primitive keys], () => rangeOverviewStream().pipe(Stream.map(toMessage)))
export const rangeOverviewStream = () =>
	apiQueryStream((api) =>
		api.queryClient.metrics.rangeOverview.queryOptions({
			input: { timezoneOffset: new Date().getTimezoneOffset() },
		}),
	)
