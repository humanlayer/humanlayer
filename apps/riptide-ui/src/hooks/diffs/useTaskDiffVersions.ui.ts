import {
	parseTaskDiffFileBaselineRow,
	parseTaskDiffFileVersionRow,
	type TaskDiffFileBaselineRowType,
	type TaskDiffFileVersionRowType,
} from '@humanlayer/streams/diff'

import type { TaskDiffVersionsStreamDB } from '@/collections/stream/task-diffs'
import type { TaskDiffProtocolState, TaskDiffResource } from '@/components/diffs/task-diff-context.ui'
import { liveQueryStream } from '@/effect-ui/live-query.ui'

export interface TaskDiffVersionsResult {
	/** Task-start bodies keyed by `fileKey`. */
	baselines: ReadonlyMap<string, TaskDiffFileBaselineRowType>
	/** Every retained body keyed by `versionId`. */
	versions: ReadonlyMap<string, TaskDiffFileVersionRowType>
	status: 'loading' | 'ready' | 'unavailable'
	error: Error | null
	protocol: TaskDiffProtocolState
}

// `useTaskDiffVersions(taskId, organizationId)` as two streams of rows plus a pure function. Two Subscriptions, one per stream,
// each rebuilt when the versions database changes (`resource.versionsStatus === 'ready' ? resource.databases.versions : null`):
//   Subscription.make('task-diff-baselines', [dbKey], () => taskDiffBaselineRowsStream(db).pipe(Stream.map(...)))
//   Subscription.make('task-diff-versions', [dbKey], () => taskDiffVersionRowsStream(db).pipe(Stream.map(...)))
// Decode in `update` when a read arrives, once per read (the hook memoised on the rows): `decodeTaskDiffBaselines(read.data)` and
// `decodeTaskDiffVersions(read.data)`, held as `opaque<ReadonlyMap<...>>()` or undefined. Then, in `view`:
//   `taskDiffVersionsResult({ taskId, organizationId, resource: h.reads.taskDiff, baselines, versions })`.
// `resource` is what `useTaskDiffDatabases()` returned (`TaskDiffProvider`).
export const taskDiffBaselineRowsStream = (database: TaskDiffVersionsStreamDB | null) =>
	liveQueryStream((q) => (database ? q.from({ baselines: database.collections.baselines }) : undefined))

export const taskDiffVersionRowsStream = (database: TaskDiffVersionsStreamDB | null) =>
	liveQueryStream((q) => (database ? q.from({ versions: database.collections.versions }) : undefined))

const EMPTY_BASELINES: ReadonlyMap<string, TaskDiffFileBaselineRowType> = new Map()
const EMPTY_VERSIONS: ReadonlyMap<string, TaskDiffFileVersionRowType> = new Map()

export const decodeTaskDiffBaselines = (
	rows: readonly { readonly id: string }[] | undefined,
): ReadonlyMap<string, TaskDiffFileBaselineRowType> =>
	rows ? new Map(rows.map((row) => [row.id, parseTaskDiffFileBaselineRow(row)] as const)) : EMPTY_BASELINES

export const decodeTaskDiffVersions = (
	rows: readonly { readonly id: string }[] | undefined,
): ReadonlyMap<string, TaskDiffFileVersionRowType> =>
	rows ? new Map(rows.map((row) => [row.id, parseTaskDiffFileVersionRow(row)] as const)) : EMPTY_VERSIONS

export const taskDiffVersionsResult = ({
	taskId,
	organizationId,
	resource,
	baselines,
	versions,
}: {
	readonly taskId: string | null | undefined
	readonly organizationId: string | null | undefined
	readonly resource: Pick<TaskDiffResource, 'databases' | 'protocol' | 'versionsStatus' | 'versionsError'>
	readonly baselines: ReadonlyMap<string, TaskDiffFileBaselineRowType>
	readonly versions: ReadonlyMap<string, TaskDiffFileVersionRowType>
}): TaskDiffVersionsResult => {
	const { databases, protocol, versionsStatus, versionsError } = resource
	if (!taskId || !organizationId) {
		return { baselines: EMPTY_BASELINES, versions: EMPTY_VERSIONS, status: 'unavailable', error: null, protocol }
	}
	if (versionsStatus === 'unavailable') {
		return {
			baselines: EMPTY_BASELINES,
			versions: EMPTY_VERSIONS,
			status: 'unavailable',
			error: versionsError,
			protocol,
		}
	}
	if (versionsStatus !== 'ready' || !databases.versions) {
		return { baselines: EMPTY_BASELINES, versions: EMPTY_VERSIONS, status: 'loading', error: null, protocol }
	}
	return { baselines, versions, status: 'ready', error: null, protocol }
}
