import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { exportThreadFeedbackMarkdown, type ProjectedCommentThread } from '@humanlayer/ui/artifact-viewer-v2'
import { ThreadDeliveryControl } from '@humanlayer/ui/artifact-viewer-v2/delivery/ThreadDeliveryControl.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema } from 'effect'

export const ArtifactThreadDeliveryProps = Schema.Struct({
	artifactId: Schema.String,
	fileName: Schema.String,
	thread: opaque<ProjectedCommentThread>(),
})

const ArtifactThreadDeliveryMessage = UiSchema.TaggedEnum({
	ClickedCopy: {},
	CompletedCopy: { error: Schema.NullOr(Schema.String) },
})

const CopyThreadFeedback = Command.make(
	'cloud/artifactViewerV2/CopyThreadFeedback',
	{ args: { artifactId: Schema.String, fileName: Schema.String, thread: opaque<ProjectedCommentThread>() } },
	({ artifactId, fileName, thread }) =>
		Effect.tryPromise({
			try: async () => {
				const feedback = exportThreadFeedbackMarkdown({ artifactId, fileName }, thread)
				if (!feedback) {
					return 'This thread is already resolved.'
				}
				await navigator.clipboard.writeText(feedback.markdown)
				return null
			},
			catch: () => 'Feedback could not be copied.',
		}).pipe(
			Effect.match({
				onSuccess: (error) => ArtifactThreadDeliveryMessage.CompletedCopy({ error }),
				onFailure: (error) => ArtifactThreadDeliveryMessage.CompletedCopy({ error }),
			}),
		),
)

/**
 * Cloud per-thread delivery leaf: Cloud has no session-launch/delivery integration, so the thread control is
 * explicitly copy-only: one Copy for Agent action per open root thread, copying the root plus all its replies (never
 * siblings), with no Copy & Resolve variant and never resolving.
 * Draw it as `ArtifactThreadDelivery(h, { key: thread.root.id, props: { artifactId, fileName, thread } })`.
 */
export const ArtifactThreadDelivery = Html.component({
	name: 'ArtifactThreadDelivery',
	props: ArtifactThreadDeliveryProps,
	model: Schema.Struct({ pending: Schema.Boolean, error: Schema.NullOr(Schema.String) }),
	message: ArtifactThreadDeliveryMessage,
	restore: false,
}).make({
	init: () => ({ pending: false, error: null }),
	update: {
		ClickedCopy: ($) => {
			if ($.model.pending) {
				return $.model
			}
			const { artifactId, fileName, thread } = $.props
			return $.evolve({ pending: true, error: null }).run(
				CopyThreadFeedback.make({ artifactId, fileName, thread }),
			)
		},
		CompletedCopy: ($, { error }) => $.evolve({ pending: false, error }),
	},
	view: (h, model) =>
		ThreadDeliveryControl(h, {
			capability: { kind: 'copy' },
			pending: model.pending,
			error: model.error,
			onCopy: () => ArtifactThreadDeliveryMessage.ClickedCopy(),
		}),
})
