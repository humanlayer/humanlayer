import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { exportFeedbackMarkdown, type ProjectedCommentThread } from '@humanlayer/ui/artifact-viewer-v2'
import { BulkDeliveryControl } from '@humanlayer/ui/artifact-viewer-v2/delivery/BulkDeliveryControl.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema } from 'effect'

export const ArtifactBulkDeliveryProps = Schema.Struct({
	artifactId: Schema.String,
	fileName: Schema.String,
	threads: opaque<readonly ProjectedCommentThread[]>(),
})

const ArtifactBulkDeliveryMessage = UiSchema.TaggedEnum({
	ClickedCopy: {},
	CompletedCopy: { error: Schema.NullOr(Schema.String) },
})

const CopyFeedback = Command.make(
	'cloud/artifactViewerV2/CopyBulkFeedback',
	{
		args: {
			artifactId: Schema.String,
			fileName: Schema.String,
			threads: opaque<readonly ProjectedCommentThread[]>(),
		},
	},
	({ artifactId, fileName, threads }) =>
		Effect.tryPromise({
			try: async () => {
				const feedback = exportFeedbackMarkdown({ artifactId, fileName }, threads)
				await navigator.clipboard.writeText(feedback.markdown)
			},
			catch: () => 'Feedback could not be copied.',
		}).pipe(
			Effect.match({
				onSuccess: () => ArtifactBulkDeliveryMessage.CompletedCopy({ error: null }),
				onFailure: (error) => ArtifactBulkDeliveryMessage.CompletedCopy({ error }),
			}),
		),
)

// Cloud has no session delivery: the bulk control is copy-only. Draw it as
// `ArtifactBulkDelivery(h, { key?, props: { artifactId, fileName, threads } })`.
export const ArtifactBulkDelivery = Html.component({
	name: 'ArtifactBulkDelivery',
	props: ArtifactBulkDeliveryProps,
	model: Schema.Struct({ pending: Schema.Boolean, error: Schema.NullOr(Schema.String) }),
	message: ArtifactBulkDeliveryMessage,
	restore: false,
}).make({
	init: () => ({ pending: false, error: null }),
	update: {
		ClickedCopy: ($) => {
			if ($.model.pending) {
				return $.model
			}
			const { artifactId, fileName, threads } = $.props
			return $.evolve({ pending: true, error: null }).run(CopyFeedback.make({ artifactId, fileName, threads }))
		},
		CompletedCopy: ($, { error }) => $.evolve({ pending: false, error }),
	},
	view: (h, model) =>
		BulkDeliveryControl(h, {
			capability: { kind: 'copy' },
			mode: 'send-and-resolve',
			count: h.props.threads.length,
			pending: model.pending,
			error: model.error,
			onCopy: () => ArtifactBulkDeliveryMessage.ClickedCopy(),
		}),
})
