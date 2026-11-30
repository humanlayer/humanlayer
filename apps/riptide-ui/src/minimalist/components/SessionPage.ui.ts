import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema, Stream } from 'effect'

import { MinimalistTaskPage } from '@/minimalist/components/TaskPage.ui'
import { ThreadView } from '@/minimalist/components/ThreadView.ui'
import { sessionOf, sessionStream } from '@/minimalist/lib/data.ui'

const SessionPageMessage = UiSchema.TaggedEnum({
	ChangedSessionTask: { taskId: Schema.NullOr(Schema.String) },
})

/**
 * A session's page: the task it belongs to when it has one, else the bare thread. Draw it under a `UiProvider`:
 *   MinimalistSessionPage(h, { props: { sessionId } })
 */
export const MinimalistSessionPage = Html.component({
	name: 'MinimalistSessionPage',
	props: Schema.Struct({ sessionId: Schema.String }),
	model: Schema.Struct({ taskId: Schema.NullOr(Schema.String) }),
	message: SessionPageMessage,
	restore: false,
}).make({
	init: () => ({ taskId: null }),
	update: {
		ChangedSessionTask: ($, { taskId }) => $.evolve({ taskId }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('session-task', [props.sessionId], ([sessionId]) =>
			sessionStream(sessionId).pipe(
				Stream.map((read) =>
					SessionPageMessage.ChangedSessionTask({ taskId: sessionOf(read)?.task_id ?? null }),
				),
			),
		),
	],
	view: (h, { taskId }) =>
		taskId
			? MinimalistTaskPage(h, { key: taskId, props: { taskId, sessionId: h.props.sessionId } })
			: ThreadView(h, { key: h.props.sessionId, props: { sessionId: h.props.sessionId } }),
})
