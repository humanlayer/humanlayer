import { keepPreviousData } from '@tanstack/query-core'
import { Effect, Stream } from 'effect'

import { queryStream } from '@/effect-ui/query.ui'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts.ui'
import { isColocatedHost, localHostIdStream } from '@/hooks/use-colocated.ui'
import { type FileMatch, fuzzySearchFiles } from '@/integrations/desktop/filesystem'
import { artifactName, isAttachment, isPromptArtifact } from '@/minimalist/lib/artifacts'

/** Where `@` looks: the task's documents, and the working directory when this machine runs the host. */
export type MentionScope = { taskId: string | null; hostId: string | null; directory: string | null }

export type Mention = { key: string; label: string; detail: string; insert: string; kind: 'doc' | 'file' | 'dir' }

/** The `@word` being typed at the caret, or null. An @ inside a word (an email) is not a mention. */
export function mentionAt(value: string, caret: number): { start: number; query: string } | null {
	const query = /(?:^|\s)@([^\s@]*)$/.exec(value.slice(0, caret))?.[1]
	return query === undefined ? null : { start: caret - query.length - 1, query }
}

/** Replaces the `@word` with the chosen mention and a space, returning where the caret goes. */
export function insertMention(
	value: string,
	at: { start: number; query: string },
	text: string,
): { value: string; caret: number } {
	const rest = value.slice(at.start + 1 + at.query.length)
	return { value: `${value.slice(0, at.start)}${text} ${rest.replace(/^ /, '')}`, caret: at.start + text.length + 1 }
}

export const MAX = 10

/** The task documents and file matches `@query` offers: matching documents first, then files. */
export function mentionsOf(query: string, artifacts: readonly TaskArtifact[], found: readonly FileMatch[]): Mention[] {
	const needle = query.toLowerCase()
	const docs: Mention[] = artifacts
		.filter((artifact) => artifact.task_slug && !isPromptArtifact(artifact) && !isAttachment(artifact))
		.filter((artifact) => artifactName(artifact.file_name).toLowerCase().includes(needle))
		.slice(0, 6)
		.map((artifact) => ({
			key: artifact.id,
			label: artifactName(artifact.file_name),
			detail: 'Task document',
			insert: `@.humanlayer/tasks/${artifact.task_slug}/${artifact.file_name}`,
			kind: 'doc',
		}))
	const files: Mention[] = (query ? found : []).map((match) => ({
		key: match.path,
		label: match.display_path.slice(match.display_path.lastIndexOf('/') + 1) || match.display_path,
		detail: match.display_path,
		insert: `@${match.path}`,
		kind: match.is_directory ? 'dir' : 'file',
	}))
	return [...docs, ...files].slice(0, MAX)
}

// `useMentions(query, scope)` as pieces. `mentionAt` and `insertMention` are plain functions above. The Model
// holds `query` (the `@word` at the caret, or null), `debounced` (initially `query ?? ''`), `files` (initially `[]`) and
// the task's artifacts, and wires three Subscriptions:
//   Subscription.make('mention-query', [query ?? ''], ([query]) =>
//     debouncedMentionQueryStream(query).pipe(Stream.map((debounced) => ChangedDebouncedMentionQuery({ debounced }))))
//   Subscription.make('mention-files', [scope?.hostId ?? null, scope?.directory ?? null, debounced, query !== null],
//     ([hostId, directory, debounced, active]) =>
//       mentionFilesStream(hostId, directory, debounced, active).pipe(Stream.map((files) => ChangedMentionFiles({ files }))))
//   Subscription.make('mention-docs', [scope?.taskId ?? null], ([taskId]) =>
//     artifactsOfTaskStream(taskId).pipe(Stream.map((artifacts) => ChangedMentionDocs({ artifacts }))))   (`./data.ui`)
// The list is `query === null ? [] : mentionsOf(query, artifacts, files)` (`mentionsOf` is above).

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
