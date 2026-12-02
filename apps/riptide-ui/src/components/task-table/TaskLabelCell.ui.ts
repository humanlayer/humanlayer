import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { SessionLabel } from '@humanlayer/ui/components/session-label-badge.ui'
import { SessionLabelBadge } from '@humanlayer/ui/components/session-label-badge.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema, Stream } from 'effect'

import { taskMostProgressedLabelStream } from '@/hooks/live-queries/useTaskMostProgressedLabel.ui'

export const TaskLabelCellProps = Schema.Struct({ taskId: Schema.String })

const TaskLabelCellMessage = UiSchema.TaggedEnum({
	ChangedLabel: { label: Schema.NullOr(opaque<SessionLabel>()) },
})

// Renders the most progressed RPI label for a task; nothing if the task has no labeled sessions.
// Draw it as `TaskLabelCell(h, { props: { taskId } })`.
export const TaskLabelCell = Html.component({
	name: 'TaskLabelCell',
	props: TaskLabelCellProps,
	model: Schema.Struct({ label: Schema.NullOr(opaque<SessionLabel>()) }),
	message: TaskLabelCellMessage,
}).make({
	init: () => ({ label: null }),
	update: {
		ChangedLabel: ($, { label }) => $.evolve({ label }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('task-label', [props.taskId], ([taskId]) =>
			taskMostProgressedLabelStream(taskId).pipe(
				Stream.map(({ label }) => TaskLabelCellMessage.ChangedLabel({ label })),
			),
		),
	],
	view: (h, model) => (model.label ? (SessionLabelBadge(h, { label: model.label }) ?? h.text('')) : h.text('')),
})
