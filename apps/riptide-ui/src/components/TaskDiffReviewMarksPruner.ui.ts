import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { eq } from '@tanstack/db'
import { Effect, Schema, Stream } from 'effect'

import { SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { noLiveQueryRead, syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { useTaskDiffReviewMarksStore } from '@/hooks/stores/taskDiffReviewMarksStore'

const syncAuthReadyStream = () =>
	bridgeStream(SyncInternalBridge).pipe(
		Stream.map((internal) => internal?.syncAuthReady ?? false),
		Stream.changes,
	)

const archivedTasksStream = () =>
	syncLiveQueryStream((q, { tasksCollection }) =>
		q
			.from({ tasks: tasksCollection })
			.where(({ tasks }) => eq(tasks.archived, true))
			.select(({ tasks }) => ({ id: tasks.id })),
	)

type ArchivedTasksRead = Stream.Success<ReturnType<typeof archivedTasksStream>>

const PrunerMessage = UiSchema.TaggedEnum({
	ChangedInputs: { read: opaque<ArchivedTasksRead>(), syncAuthReady: Schema.Boolean },
})

// `useMountEffect` of `PruneArchivedTaskMarks`.
const PruneArchivedTaskMarks = Command.make(
	'app/task-diff-review-marks-pruner/PruneArchivedTaskMarks',
	{ args: { archivedTaskIds: Schema.Array(Schema.String) } },
	({ archivedTaskIds }) =>
		Effect.sync(() => {
			useTaskDiffReviewMarksStore.getState().pruneTasks(new Set(archivedTaskIds))
		}).pipe(Effect.as(Component.noop)),
)

/**
 * Drops saved diff review marks for tasks archived from another device or the CLI. Archive
 * actions in this app clear their own task; this catches the rest once the synced task list
 * loads. Draws nothing.
 */
export const TaskDiffReviewMarksPruner = Html.component({
	name: 'TaskDiffReviewMarksPruner',
	props: Schema.Struct({}),
	model: Schema.Struct({
		read: opaque<ArchivedTasksRead>(),
		syncAuthReady: Schema.Boolean,
		// The React child was mounted: it prunes once per mount, not on every list change.
		pruning: Schema.Boolean,
	}),
	message: PrunerMessage,
}).make({
	init: ($) => $.set({ read: noLiveQueryRead(), syncAuthReady: false, pruning: false }),
	update: {
		ChangedInputs: ($, { read, syncAuthReady }) => {
			// Electric reports a shape ready on any error, so readiness means nothing until sync can
			// authenticate. Pruning only archived tasks keeps an empty or failed list harmless.
			const pruning = syncAuthReady && read.isReady
			const next = $.evolve({ read, syncAuthReady, pruning })
			return pruning && !$.model.pruning
				? next.run(PruneArchivedTaskMarks.make({ archivedTaskIds: (read.data ?? []).map((task) => task.id) }))
				: next
		},
	},
	subscriptions: () => [
		Subscription.make(
			'archived-tasks',
			Stream.zipLatest(archivedTasksStream(), syncAuthReadyStream()).pipe(
				Stream.map(([read, syncAuthReady]) => PrunerMessage.ChangedInputs({ read, syncAuthReady })),
			),
		),
	],
	view: (h) => h.text(''),
})
