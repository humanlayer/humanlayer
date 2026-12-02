import type { WorkspaceState } from '@humanlayer/schemas/effect/workspace'
import { parseTaskDiffFileRow, type TaskDiffFileRowType } from '@humanlayer/streams/diff'
import type { DiffFileSort } from '@humanlayer/ui/components/diff-review/diff-file-sort-toggle.ui'
import { taskDiffDisplayPath } from '@humanlayer/ui/lib/diff-review/task-diff-display-path'

import type { TaskDiffFilesStreamDB } from '@/collections/stream/task-diffs'
import type { TaskDiffDatabaseStatus } from '@/components/diffs/task-diff-context.ui'
import { liveQueryStream } from '@/effect-ui/live-query.ui'
import { orderTaskDiffFiles } from '@/hooks/diffs/sort-task-diff-files'

// `useTaskDiffFiles(taskId, organizationId, workspaceId, workspaceState)` as a stream of the stream rows plus pure functions.
// The plain functions (`uniqueTaskDiffFiles`, `isTaskDiffEligible`, `getTaskDiffEligibilityStatus`) are defined below;
// `orderTaskDiffFiles` lives in `sort-task-diff-files`.
//   Model:  `read: opaque<LiveQueryRead<...>>()`, initial `noLiveQueryRead()`; `fileSort` and `fileOrderIds` from
//           `taskDiffVisibilityStream(store, (s) => s.fileSort)` / `(s) => s.fileOrderIds`.
//   Subscription, keyed on whether the files database is open (the hook's `filesStatus === 'ready'`), and rebuilt when the database changes:
//     Subscription.make('task-diff-files', [taskId], () =>
//       taskDiffFileRowsStream(resource.filesStatus === 'ready' ? resource.databases.files : null).pipe(Stream.map(...)))
//   Result: `taskDiffFilesResult({ resource fields, read.data, fileSort, fileOrderIds })` in `view` or `update`.
//   `resource` is `h.reads.taskDiff` (`TaskDiffProvider`), which is what `useTaskDiffDatabases()` returned.
export const taskDiffFileRowsStream = (database: TaskDiffFilesStreamDB | null) =>
	liveQueryStream((q) => (database ? q.from({ files: database.collections.files }) : undefined))

const EMPTY_ROWS: TaskDiffFileRowType[] = []

export type TaskDiffFilesStatus = 'loading' | 'ready' | 'unavailable'

/** Project stream rows into the one-file-per-visible-path identity used by the review UI. */
export function uniqueTaskDiffFiles(rows: readonly TaskDiffFileRowType[]): TaskDiffFileRowType[] {
	const latestByPath = new Map<string, TaskDiffFileRowType>()
	for (const row of rows) {
		const path = taskDiffDisplayPath(row)
		const previous = latestByPath.get(path)
		if (
			!previous ||
			row.updatedAt > previous.updatedAt ||
			(row.updatedAt === previous.updatedAt && row.id > previous.id)
		) {
			latestByPath.set(path, row)
		}
	}
	return [...latestByPath.values()]
}

export interface TaskDiffFilesResult {
	rows: TaskDiffFileRowType[]
	status: TaskDiffFilesStatus
	error: Error | null
}

interface TaskDiffEligibilityStatusInput {
	taskId: string | null | undefined
	workspaceId: string | null
	workspaceState: WorkspaceState | null
}

export function isTaskDiffEligible(workspaceId: string | null, workspaceState: WorkspaceState | null): boolean {
	return (
		workspaceId !== null ||
		(workspaceState !== null &&
			workspaceState.repos.length > 0 &&
			workspaceState.repos.every((repo) => Boolean(repo.sourceRef)))
	)
}

export function getTaskDiffEligibilityStatus({
	taskId,
	workspaceId,
	workspaceState,
}: TaskDiffEligibilityStatusInput): TaskDiffFilesStatus {
	if (!taskId || !isTaskDiffEligible(workspaceId, workspaceState)) return 'unavailable'
	return 'ready'
}

export interface TaskDiffFilesInput {
	readonly taskId: string | null | undefined
	readonly organizationId: string | null | undefined
	readonly workspaceId: string | null
	readonly workspaceState: WorkspaceState | null
	readonly filesStatus: TaskDiffDatabaseStatus
	readonly filesError: Error | null
	/** `read.data` of the files live query. */
	readonly streamRows: readonly Parameters<typeof parseTaskDiffFileRow>[0][] | undefined
	readonly fileSort: DiffFileSort
	readonly fileOrderIds: readonly string[]
}

export const taskDiffFilesResult = ({
	taskId,
	organizationId,
	workspaceId,
	workspaceState,
	filesStatus,
	filesError,
	streamRows,
	fileSort,
	fileOrderIds,
}: TaskDiffFilesInput): TaskDiffFilesResult => {
	const eligibilityStatus = getTaskDiffEligibilityStatus({ taskId, workspaceId, workspaceState })
	if (eligibilityStatus !== 'ready') {
		return { rows: EMPTY_ROWS, status: eligibilityStatus, error: null }
	}
	if (!organizationId) {
		return { rows: EMPTY_ROWS, status: 'loading', error: null }
	}
	if (filesStatus === 'unavailable') {
		return { rows: EMPTY_ROWS, status: 'unavailable', error: filesError }
	}
	if (filesStatus !== 'ready') {
		return { rows: EMPTY_ROWS, status: 'loading', error: null }
	}
	// Decoded only here, past every placeholder state: `parseTaskDiffFileRow` throws on a row the schema no longer matches.
	const rows = orderTaskDiffFiles(
		uniqueTaskDiffFiles((streamRows ?? []).map((row) => parseTaskDiffFileRow(row))),
		fileSort,
		fileOrderIds,
	)
	return { rows, status: 'ready', error: null }
}
