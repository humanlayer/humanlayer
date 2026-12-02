import { apiQueryStream } from '@/effect-ui/query.ui'

// `useScatterFilterOptions()` as a Stream of the query result (Model field `opaque<QueryObserverResult<Data>>()`). The scatter's model / agent / repo dropdown options. Takes NO range: fetched once per page load.
//   Subscription.make('name', [...primitive keys], () => scatterFilterOptionsStream().pipe(Stream.map(toMessage)))
export const scatterFilterOptionsStream = () =>
	apiQueryStream((api) =>
		api.queryClient.metrics.scatterFilterOptions.queryOptions({
			input: { timezoneOffset: new Date().getTimezoneOffset() },
		}),
	)
