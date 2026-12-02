import type { TaskCursor, TokenUseMeasure } from '@humanlayer/riptide-api-contract/api/metrics/tokenUseByTask'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { InfiniteQueryObserver, keepPreviousData } from '@tanstack/query-core'
import { Stream } from 'effect'

import { ApiBridge } from '@/effect-ui/bridge-keys'
import { readQueryClient } from '@/effect-ui/query.ui'

import type { MetricsRange } from './range'

/** Spelled out so the optional members can be assigned rather than spread in conditionally. */
type TokenUseInput = MetricsRange & {
	timezoneOffset: number
	measure: TokenUseMeasure
	search?: string
	cursor?: TaskCursor
}

const tokenUseInput = (
	range: MetricsRange,
	measure: TokenUseMeasure,
	trimmed: string,
	cursor: TaskCursor | undefined,
) => {
	const input: TokenUseInput = { ...range, timezoneOffset: new Date().getTimezoneOffset(), measure }
	if (trimmed) {
		input.search = trimmed
	}
	if (cursor) {
		input.cursor = cursor
	}
	return input
}

// `useTokenUseByTask(range, measure, search, enabled)` as a Stream of the infinite query result (Model field `opaque<InfiniteQueryObserverResult<InfiniteData<Page>>>()`; call `result.fetchNextPage()` inside a Command). The ranked task list paged as the reader scrolls. `measure` and `search` are part of the key, so changing either starts a fresh list; the previous pages stay on screen meanwhile so the filter input does not unmount mid-word.
//   Subscription.make('name', [...primitive keys], () => tokenUseByTaskStream(range, measure, search, enabled).pipe(Stream.map(toMessage)))
export const tokenUseByTaskStream = (range: MetricsRange, measure: TokenUseMeasure, search: string, enabled = true) => {
	// Normalised into the key so " fold" and "fold" are one query, and an empty box is the same key as no box.
	const trimmed = search.trim()
	return bridgeStream(ApiBridge).pipe(
		Stream.switchMap((api) =>
			Stream.suspend(() => {
				const observer = new InfiniteQueryObserver(
					readQueryClient(),
					api.queryClient.metrics.tokenUseByTask.infiniteOptions({
						input: (cursor: TaskCursor | undefined) => tokenUseInput(range, measure, trimmed, cursor),
						initialPageParam: undefined as TaskCursor | undefined,
						// The server returns null once a page comes back short, so the scroll always terminates.
						getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
						placeholderData: keepPreviousData,
						// The hidden lens must not query for a result nothing renders.
						enabled,
					}),
				)
				return storeStream({
					subscribe: (changed) => observer.subscribe(() => changed()),
					read: () => observer.getCurrentResult(),
				})
			}),
		),
	)
}
