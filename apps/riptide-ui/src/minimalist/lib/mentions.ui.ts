import { keepPreviousData } from '@tanstack/query-core'
import { Effect, Stream } from 'effect'

import { queryStream } from '@/effect-ui/query.ui'
import { isColocatedHost, localHostIdStream } from '@/hooks/use-colocated.ui'
import { type FileMatch, fuzzySearchFiles } from '@/integrations/desktop/filesystem'

import { MAX } from './mentions'

// `useMentions(query, scope)` as pieces. `mentionAt` and `insertMention` are plain functions in `./mentions`. The Model
// holds `query` (the `@word` at the caret, or null), `debounced` (initially `query ?? ''`), `files` (initially `[]`) and
// the task's artifacts, and wires three Subscriptions:
//   Subscription.make('mention-query', [query ?? ''], ([query]) =>
//     debouncedMentionQueryStream(query).pipe(Stream.map((debounced) => ChangedDebouncedMentionQuery({ debounced }))))
//   Subscription.make('mention-files', [scope?.hostId ?? null, scope?.directory ?? null, debounced, query !== null],
//     ([hostId, directory, debounced, active]) =>
//       mentionFilesStream(hostId, directory, debounced, active).pipe(Stream.map((files) => ChangedMentionFiles({ files }))))
//   Subscription.make('mention-docs', [scope?.taskId ?? null], ([taskId]) =>
//     artifactsOfTaskStream(taskId).pipe(Stream.map((artifacts) => ChangedMentionDocs({ artifacts }))))   (`./data.ui`)
// The list is `query === null ? [] : mentionsOf(query, artifacts, files)` (`mentionsOf` is in `./mentions`).

const DEBOUNCE = '120 millis'

// `useDebounce(query, 120)`: the Subscription restarts on every key press, which cancels the wait, so only a query
// that stood still for 120 ms arrives. The Model starts with the query it mounted with, as the hook did.
export const debouncedMentionQueryStream = (query: string): Stream.Stream<string> =>
	Stream.fromEffect(Effect.sleep(DEBOUNCE).pipe(Effect.as(query)))

// The file matches for the debounced query: a fuzzy search of the working directory, only while a mention is being
// typed, this machine runs the host, and there is a directory and a query. While nothing is searched, or a new search
// is out, nothing is emitted, so the Model keeps the last matches (`keepPreviousData`).
export const mentionFilesStream = (
	hostId: string | null,
	directory: string | null,
	debounced: string,
	active: boolean,
): Stream.Stream<readonly FileMatch[]> =>
	localHostIdStream().pipe(
		Stream.switchMap((localHostId) =>
			queryStream({
				queryKey: ['minimalist-mentions', directory, debounced],
				queryFn: () => fuzzySearchFiles(debounced, directory ? [directory] : [], MAX),
				enabled: active && isColocatedHost(localHostId, hostId) && directory !== null && debounced.length > 0,
				placeholderData: keepPreviousData,
			}),
		),
		Stream.filter((result) => result.data !== undefined),
		Stream.map((result) => result.data ?? []),
	)
