import { Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { WorkspaceState } from '@humanlayer/schemas/effect/workspace'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { eq } from '@tanstack/db'
import { Data, Effect, Queue, Schema, Stream } from 'effect'

import {
	createTaskDiffFilesDatabase,
	createTaskDiffVersionsDatabase,
	probeTaskDiffProtocol,
	type TaskDiffDatabases,
	type TaskDiffFilesStreamDB,
	type TaskDiffVersionsStreamDB,
} from '@/collections/stream/task-diffs'
import { AuthBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { noLiveQueryRead, syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { getMissingReviewVersionIds } from '@/hooks/diffs/useTaskDiffComparisons.ui'
import { useTaskDiffReviewMarksStore } from '@/hooks/stores/taskDiffReviewMarksStore'
import { useTaskDiffReviewStore } from '@/hooks/stores/taskDiffReviewStore'
import { createTaskDiffVisibilityStore } from '@/hooks/stores/taskDiffVisibilityStore.ui'
import type { TaskDiffVisibilityStore } from '@/hooks/stores/taskDiffVisibilityStore.ui'
import { isNotFoundError } from '@/hooks/useStreamLiveness.ui'
import { logger } from '@/lib/logger'

import type { TaskDiffDatabaseStatus, TaskDiffProtocolState, TaskDiffResource } from './task-diff-context.ui'
import { TaskDiffProvider } from './task-diff-context.ui'

/** How often a scope without the new payload stream checks again, e.g. after a daemon update. */
export const TASK_DIFF_PROTOCOL_PROBE_INTERVAL_MS = 5_000
export const TASK_DIFF_FILES_RETRY_INTERVAL_MS = 5_000

/**
 * Once the versions stream has replayed, a reviewed version it lacks will never arrive (the
 * stream was rebuilt). Forget it so the file compares from task start again.
 */
export function dropMissingReviewMarks(taskId: string, database: TaskDiffVersionsStreamDB): void {
	const marks = useTaskDiffReviewMarksStore.getState()
	const missing = getMissingReviewVersionIds(
		[marks.reviewedByTask[taskId] ?? {}, marks.unmarkedByTask[taskId] ?? {}],
		database.collections.versions,
	)
	if (missing.length > 0) marks.dropReviewVersions(taskId, missing)
}

const DatabaseStatus = Schema.Literals(['loading', 'ready', 'unavailable'])
const ProtocolState = Schema.Literals(['probing', 'versions', 'update-required', 'none'])

// The port of `TaskDiffVisibilityStoreProvider`: makes the task's visibility store once and shares it with everything in its closure.
// Provide: `TaskDiffVisibilityStoreProvider(h, { props: { taskId }, view: () => children })`.
// Read: `reads: { visibility: TaskDiffVisibilityStoreProvider }` on a component, then `h.reads.visibility` is the store
// (`taskDiffVisibilityStream(store, select)` from `taskDiffVisibilityStore.ui` reads it, `store.getState()` acts on it).
export const TaskDiffVisibilityStoreProvider = Html.component({
	name: 'TaskDiffVisibilityStoreProvider',
	props: Schema.Struct({ taskId: Schema.String }),
	model: Schema.Struct({ store: opaque<TaskDiffVisibilityStore>() }),
	message: Schema.Never,
	restore: false,
	shares: {
		value: ({ model }) => model.store,
	},
}).make({
	init: ({ props }) => ({ store: createTaskDiffVisibilityStore(props.taskId) }),
	update: ($) => $.model,
})

const TaskDiffDatabaseScopeMessage = UiSchema.TaggedEnum({
	OpenedFilesDatabase: { database: opaque<TaskDiffFilesStreamDB>() },
	LoadedFiles: {},
	WaitedForFilesStream: {},
	FailedFiles: { error: opaque<Error>() },
	ProbedProtocol: { protocol: Schema.Literals(['versions', 'update-required', 'none']) },
	FailedProbe: { error: opaque<Error>() },
	OpenedVersionsDatabase: { database: opaque<TaskDiffVersionsStreamDB>() },
	LoadedVersions: {},
	FailedVersions: { error: opaque<Error>() },
})
type ScopeMessage = typeof TaskDiffDatabaseScopeMessage.Type

interface StreamLocation {
	readonly taskId: string
	readonly organizationId: string
	readonly getAccessToken: () => Promise<string | null>
}

interface OpenedDatabases {
	files: TaskDiffFilesStreamDB | null
	versions: TaskDiffVersionsStreamDB | null
}

type Offer = (message: ScopeMessage) => Effect.Effect<void>

type Settled = { readonly failed: false } | { readonly failed: true; readonly error: unknown }

// What a stream preload or probe rejected with.
class TaskDiffStreamError extends Data.TaggedError('TaskDiffStreamError')<{ readonly cause: unknown }> {}

const settle = (promise: () => Promise<unknown>): Effect.Effect<Settled> =>
	Effect.tryPromise({ try: promise, catch: (cause) => new TaskDiffStreamError({ cause }) }).pipe(
		Effect.match({
			onSuccess: (): Settled => ({ failed: false }),
			onFailure: (error): Settled => ({ failed: true, error: error.cause }),
		}),
	)

const errorOf = (error: unknown, fallback: string): Error => (error instanceof Error ? error : new Error(fallback))

// Opens the files stream, and again every retry interval while it fails.
const openFiles = (location: StreamLocation, opened: OpenedDatabases, offer: Offer): Effect.Effect<void> =>
	Effect.gen(function* () {
		const database = createTaskDiffFilesDatabase(location)
		opened.files = database
		yield* offer(TaskDiffDatabaseScopeMessage.OpenedFilesDatabase({ database }))
		const outcome = yield* settle(() => database.preload())
		if (!outcome.failed) {
			yield* offer(TaskDiffDatabaseScopeMessage.LoadedFiles())
			return
		}
		database.close()
		// A stream the daemon has not created yet is not an error: the retry finds it.
		if (isNotFoundError(outcome.error)) {
			yield* offer(TaskDiffDatabaseScopeMessage.WaitedForFilesStream())
		} else {
			yield* offer(
				TaskDiffDatabaseScopeMessage.FailedFiles({
					error: errorOf(outcome.error, 'Unable to load task diff files'),
				}),
			)
		}
		yield* Effect.sleep(TASK_DIFF_FILES_RETRY_INTERVAL_MS)
		return yield* openFiles(location, opened, offer)
	})

const openVersions = (location: StreamLocation, opened: OpenedDatabases, offer: Offer): Effect.Effect<void> =>
	Effect.gen(function* () {
		const database = createTaskDiffVersionsDatabase(location)
		opened.versions = database
		yield* offer(TaskDiffDatabaseScopeMessage.OpenedVersionsDatabase({ database }))
		const outcome = yield* settle(() => database.preload())
		if (outcome.failed) {
			yield* offer(
				TaskDiffDatabaseScopeMessage.FailedVersions({
					error: errorOf(outcome.error, 'Unable to load task diff file versions'),
				}),
			)
			return
		}
		yield* Effect.sync(() => {
			dropMissingReviewMarks(location.taskId, database)
		})
		yield* offer(TaskDiffDatabaseScopeMessage.LoadedVersions())
	})

// Until the new stream exists, keep checking: the first capture creates it, and an updated daemon creates it next to an old `diff-patches` stream.
const probe = (location: StreamLocation, opened: OpenedDatabases, offer: Offer): Effect.Effect<void> =>
	Effect.gen(function* () {
		const protocol = yield* Effect.tryPromise({
			try: () => probeTaskDiffProtocol(location),
			catch: (cause) => new TaskDiffStreamError({ cause }),
		}).pipe(
			Effect.match({
				onSuccess: (value) => ({ failed: false as const, value }),
				onFailure: (error) => ({ failed: true as const, error: error.cause }),
			}),
		)
		if (protocol.failed) {
			yield* offer(
				TaskDiffDatabaseScopeMessage.FailedProbe({
					error: errorOf(protocol.error, 'Unable to check task diff streams'),
				}),
			)
		} else {
			yield* offer(TaskDiffDatabaseScopeMessage.ProbedProtocol({ protocol: protocol.value }))
			if (protocol.value === 'versions') {
				return yield* openVersions(location, opened, offer)
			}
		}
		yield* Effect.sleep(TASK_DIFF_PROTOCOL_PROBE_INTERVAL_MS)
		return yield* probe(location, opened, offer)
	})

// The mount effect of `TaskDiffDatabaseScope`: opens and retries both streams while the scope is drawn, and on the way
// out leaves fullscreen review of the task and closes what it opened.
const taskDiffDatabasesStream = (taskId: string, organizationId: string): Stream.Stream<ScopeMessage> =>
	Stream.callback<ScopeMessage>((queue) =>
		Effect.gen(function* () {
			const opened: OpenedDatabases = { files: null, versions: null }
			const location: StreamLocation = {
				taskId,
				organizationId,
				getAccessToken: () => readBridge(AuthBridge).getAccessToken(),
			}
			const offer: Offer = (message) =>
				Effect.sync(() => {
					Queue.offerUnsafe(queue, message)
				})
			yield* Effect.addFinalizer(() =>
				Effect.sync(() => {
					const presentation = useTaskDiffReviewStore.getState().presentationByTask[taskId]
					if (presentation?.active === 'fullscreen') {
						useTaskDiffReviewStore.getState().setPresentation(taskId, {
							active: presentation.fullscreenOrigin,
							fullscreenOrigin: null,
						})
					}
					opened.files?.close()
					opened.versions?.close()
				}),
			)
			yield* Effect.sync(() => {
				logger.info('[task-diffs] preloading route resources', { organizationId, taskId })
			})
			yield* Effect.forkScoped(openFiles(location, opened, offer))
			yield* Effect.forkScoped(probe(location, opened, offer))
		}),
	)

const versionsStatusOf = (protocol: 'versions' | 'update-required' | 'none'): TaskDiffDatabaseStatus =>
	protocol === 'update-required' ? 'unavailable' : 'loading'

// The port of `TaskDiffDatabaseScope`: opens the task's diff streams and shares them (`TaskDiffProvider`) with the task's
// visibility store (`TaskDiffVisibilityStoreProvider`) with everything drawn in `children`. Key it on the task, as the
// React scope was.
//   TaskDiffDatabaseScope(h, { key: `${organizationId}:${taskId}`, props: { taskId, organizationId }, slots: { children } })
export const TaskDiffDatabaseScope = Html.component({
	name: 'TaskDiffDatabaseScope',
	props: Schema.Struct({
		taskId: Schema.String,
		organizationId: Schema.String,
		workspaceId: Schema.optional(Schema.NullOr(Schema.String)),
		workspaceState: Schema.optional(Schema.NullOr(opaque<WorkspaceState>())),
	}),
	model: Schema.Struct({
		databases: opaque<TaskDiffDatabases>(),
		filesStatus: DatabaseStatus,
		filesError: Schema.NullOr(opaque<Error>()),
		protocol: ProtocolState,
		versionsStatus: DatabaseStatus,
		versionsError: Schema.NullOr(opaque<Error>()),
	}),
	message: TaskDiffDatabaseScopeMessage,
	// The streams are reopened from `init`, never restored.
	restore: false,
}).make({
	init: () => ({
		databases: { files: null, versions: null },
		filesStatus: 'loading',
		filesError: null,
		protocol: 'probing',
		versionsStatus: 'loading',
		versionsError: null,
	}),
	update: {
		OpenedFilesDatabase: ($, { database }) =>
			$.evolve({ databases: (databases) => ({ ...databases, files: database }) }),
		LoadedFiles: ($) => $.evolve({ filesError: null, filesStatus: 'ready' }),
		WaitedForFilesStream: ($) => $.evolve({ filesError: null, filesStatus: 'loading' }),
		FailedFiles: ($, { error }) => $.evolve({ filesError: error, filesStatus: 'unavailable' }),
		ProbedProtocol: ($, { protocol }) =>
			$.evolve({ protocol, versionsError: null, versionsStatus: versionsStatusOf(protocol) }),
		FailedProbe: ($, { error }) => $.evolve({ versionsError: error, versionsStatus: 'unavailable' }),
		OpenedVersionsDatabase: ($, { database }) =>
			$.evolve({ databases: (databases) => ({ ...databases, versions: database }) }),
		LoadedVersions: ($) => $.evolve({ versionsError: null, versionsStatus: 'ready' }),
		FailedVersions: ($, { error }) => $.evolve({ versionsError: error, versionsStatus: 'unavailable' }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('task-diff-databases', [props.taskId, props.organizationId], ([taskId, organizationId]) =>
			taskDiffDatabasesStream(taskId, organizationId),
		),
	],
	// Headless: what is drawn inside is the caller's closure, so the readers in it have the providers above them.
	parts: (p, model) => {
		const resource: TaskDiffResource = {
			taskId: p.props.taskId,
			organizationId: p.props.organizationId,
			workspaceId: p.props.workspaceId ?? null,
			workspaceState: p.props.workspaceState ?? null,
			databases: model.databases,
			filesStatus: model.filesStatus,
			filesError: model.filesError,
			protocol: model.protocol satisfies TaskDiffProtocolState,
			versionsStatus: model.versionsStatus,
			versionsError: model.versionsError,
		}
		return { resource }
	},
})

const tasksStream = (taskId: string) =>
	syncLiveQueryStream((q, { tasksCollection }) =>
		q.from({ tasks: tasksCollection }).where(({ tasks }) => eq(tasks.id, taskId)),
	)

type TasksRead = Stream.Success<ReturnType<typeof tasksStream>>

const TaskDiffScopeMessage = UiSchema.TaggedEnum({
	ChangedTasks: { read: opaque<TasksRead>() },
	ChangedSyncAuthReady: { syncAuthReady: Schema.Boolean },
	ChangedAuthLoading: { isLoading: Schema.Boolean },
})

// What `useLiveQuery` returns on the first render of a query that has not answered yet.
const pendingTasksRead = (): TasksRead => ({ ...noLiveQueryRead(), isReady: false, isLoading: true })

// The port of `TaskDiffScope`: waits for the task row and sync auth (`loading`), says so when the task is not there
// (`missing`), and otherwise draws `children` inside the task's `TaskDiffDatabaseScope`. Key it on the task, as the React
// scope was (a new `key` is a new scope):
//   TaskDiffScope(h, { key: taskId, props: { taskId }, slots: { children, loading, missing } })
// A function over headless owners, not a component with slots: slot content belongs to the caller, so a reader in it
// would not have the providers of this scope above it. Here `children` is placed in the owners' closures.
type TaskDiffGate =
	| { readonly status: 'loading' }
	| { readonly status: 'missing' }
	| {
			readonly status: 'ready'
			readonly organizationId: string
			readonly workspaceId: string | null
			readonly workspaceState: WorkspaceState | null
	  }

const TaskDiffScopeGate = Html.component({
	name: 'TaskDiffScope',
	props: Schema.Struct({ taskId: Schema.String }),
	model: Schema.Struct({
		tasks: opaque<TasksRead>(),
		syncAuthReady: Schema.Boolean,
		isAuthLoading: Schema.Boolean,
	}),
	message: TaskDiffScopeMessage,
	restore: false,
}).make({
	init: () => ({
		tasks: pendingTasksRead(),
		syncAuthReady: hasBridge(SyncInternalBridge) ? (readBridge(SyncInternalBridge)?.syncAuthReady ?? false) : false,
		isAuthLoading: hasBridge(AuthBridge) ? readBridge(AuthBridge).isLoading : true,
	}),
	update: {
		ChangedTasks: ($, { read }) => $.evolve({ tasks: read }),
		ChangedSyncAuthReady: ($, { syncAuthReady }) => $.evolve({ syncAuthReady }),
		ChangedAuthLoading: ($, { isLoading }) => $.evolve({ isAuthLoading: isLoading }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('task', [props.taskId], ([taskId]) =>
			tasksStream(taskId).pipe(Stream.map((read) => TaskDiffScopeMessage.ChangedTasks({ read }))),
		),
		Subscription.make(
			'sync-auth-ready',
			bridgeStream(SyncInternalBridge).pipe(
				Stream.map((internal) => internal?.syncAuthReady ?? false),
				Stream.changes,
				Stream.map((syncAuthReady) => TaskDiffScopeMessage.ChangedSyncAuthReady({ syncAuthReady })),
			),
		),
		Subscription.make(
			'auth-loading',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => auth.isLoading),
				Stream.changes,
				Stream.map((isLoading) => TaskDiffScopeMessage.ChangedAuthLoading({ isLoading })),
			),
		),
	],
	parts: (_p, model): TaskDiffGate => {
		const task = model.tasks.data?.[0]
		const organizationId = task?.organization_id
		const isTaskSettled = model.tasks.isReady && !model.tasks.isLoading && model.syncAuthReady
		if (model.isAuthLoading || (!organizationId && !isTaskSettled)) {
			return { status: 'loading' }
		}
		if (!organizationId) {
			return { status: 'missing' }
		}
		return {
			status: 'ready',
			organizationId,
			workspaceId: task?.workspace_id ?? null,
			workspaceState: task?.workspace_state ?? null,
		}
	},
})

// Places what the caller passes without an element of its own; it stands where the caller put it, under the owners.
const ScopeContent = Html.component({
	name: 'TaskDiffScopeContent',
	props: Schema.Struct({}),
	model: Schema.Null,
	message: Schema.Never,
	slots: ['children'],
	restore: false,
}).make({
	init: () => null,
	update: ($) => $.model,
	view: (h) => h.slots.children,
})

export const TaskDiffScope = <Msg, RC = never, RL = never, RM = never>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string
		readonly props: { readonly taskId: string }
		readonly slots: {
			readonly children?: View.Input<Msg, RC>
			readonly loading?: View.Input<Msg, RL>
			readonly missing?: View.Input<Msg, RM>
		}
	},
) =>
	TaskDiffScopeGate<Msg, RC | RL | RM>(h, {
		key: input.key,
		props: input.props,
		view: (gate) => {
			if (gate.status === 'loading') {
				return ScopeContent(h, { key: 'loading', props: {}, slots: { children: input.slots.loading } })
			}
			if (gate.status === 'missing') {
				return ScopeContent(h, { key: 'missing', props: {}, slots: { children: input.slots.missing } })
			}
			return TaskDiffDatabaseScope(h, {
				key: `${gate.organizationId}:${input.props.taskId}`,
				props: {
					taskId: input.props.taskId,
					organizationId: gate.organizationId,
					workspaceId: gate.workspaceId,
					workspaceState: gate.workspaceState,
				},
				view: (database) =>
					TaskDiffProvider(h, {
						props: { resource: database.resource },
						view: () =>
							TaskDiffVisibilityStoreProvider(h, {
								props: { taskId: input.props.taskId },
								view: () =>
									ScopeContent(h, {
										key: 'children',
										props: {},
										slots: { children: input.slots.children },
									}),
							}),
					}),
			})
		},
	})

// Reads the task's diff resource and visibility store where it stands, for a caller that is not itself under the scope in a
// component of its own (a slotted component's own view cannot be the place where slot content gets its owners).
export const TaskDiffReads = Html.component({
	name: 'TaskDiffReads',
	props: Schema.Struct({}),
	model: Schema.Null,
	message: Schema.Never,
	reads: { taskDiff: TaskDiffProvider, visibility: TaskDiffVisibilityStoreProvider },
	restore: false,
}).make({
	init: () => null,
	update: ($) => $.model,
	parts: (p) => ({ resource: p.reads.taskDiff, visibilityStore: p.reads.visibility }),
})
