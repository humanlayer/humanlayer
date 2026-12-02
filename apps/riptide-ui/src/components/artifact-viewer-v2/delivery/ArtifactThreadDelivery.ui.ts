import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactDeliveryCapability, ProjectedCommentThread } from '@humanlayer/ui/artifact-viewer-v2'
import { ThreadDeliveryControl } from '@humanlayer/ui/artifact-viewer-v2/delivery/ThreadDeliveryControl.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema } from 'effect'

import type { ArtifactReviewDelivery } from '../ArtifactViewerV2.ui'
import {
	type ArtifactFeedbackDeliveryOutcome,
	type ArtifactFeedbackDeliveryProgress,
	beginArtifactFeedbackDelivery,
	copyArtifactFeedback,
	deliverArtifactFeedback,
	idleArtifactFeedbackDelivery,
	settleArtifactFeedbackDelivery,
} from './useArtifactFeedbackDelivery.ui'
import { threadArtifactFeedbackExporter } from './useThreadArtifactDelivery.ui'

export const ArtifactThreadDeliveryProps = Schema.Struct({
	artifactId: Schema.String,
	fileName: Schema.String,
	delivery: opaque<ArtifactReviewDelivery>(),
	thread: opaque<ProjectedCommentThread>(),
})

const ArtifactThreadDeliveryMessage = UiSchema.TaggedEnum({
	ClickedDeliver: {},
	ClickedCopy: {},
	CompletedDelivery: { outcome: opaque<ArtifactFeedbackDeliveryOutcome>() },
})

const Args = {
	artifactId: Schema.String,
	fileName: Schema.String,
	capability: opaque<ArtifactDeliveryCapability>(),
	resolveBatch: opaque<ArtifactReviewDelivery['resolveBatch']>(),
	thread: opaque<ProjectedCommentThread>(),
}

const settled = (outcome: ArtifactFeedbackDeliveryOutcome) =>
	ArtifactThreadDeliveryMessage.CompletedDelivery({ outcome })

// `delivery.deliver('send')`: per-thread delivery is send only; send-and-resolve stays a bulk-review action.
const DeliverThread = Command.make(
	'app/artifactViewerV2/DeliverThread',
	{ args: Args },
	({ artifactId, fileName, capability, resolveBatch, thread }) =>
		deliverArtifactFeedback({
			artifactId,
			capability,
			mode: 'send',
			exportFeedback: threadArtifactFeedbackExporter({ artifactId, fileName, thread }),
			resolveBatch: (input) => Effect.tryPromise(() => resolveBatch(input)),
		}).pipe(Effect.map(settled)),
)

// `delivery.copy()`, for a capability that can only copy.
const CopyThread = Command.make(
	'app/artifactViewerV2/CopyThread',
	{ args: { artifactId: Schema.String, fileName: Schema.String, thread: opaque<ProjectedCommentThread>() } },
	({ artifactId, fileName, thread }) =>
		copyArtifactFeedback(threadArtifactFeedbackExporter({ artifactId, fileName, thread })).pipe(
			Effect.map(settled),
		),
)

/**
 * Wired per-thread delivery leaf, composed by the rail into every OPEN root thread's delivery slot. Binds one root
 * thread to the shared capability, the immediate send/queue dispatcher. Per-thread delivery is intentionally send only;
 * send-and-resolve remains a bulk-review action. Intentionally NOT in the command palette.
 * Draw it as `ArtifactThreadDelivery(h, { key: thread.root.id, props: { artifactId, fileName, delivery, thread } })`.
 */
export const ArtifactThreadDelivery = Html.component({
	name: 'ArtifactThreadDelivery',
	props: ArtifactThreadDeliveryProps,
	model: Schema.Struct({ progress: opaque<ArtifactFeedbackDeliveryProgress>() }),
	message: ArtifactThreadDeliveryMessage,
	restore: false,
}).make({
	init: () => ({ progress: idleArtifactFeedbackDelivery }),
	update: {
		ClickedDeliver: ($) => {
			if ($.model.progress.pending) {
				return $.model
			}
			const { artifactId, fileName, delivery, thread } = $.props
			return $.evolve({ progress: beginArtifactFeedbackDelivery() }).run(
				DeliverThread.make({
					artifactId,
					fileName,
					capability: delivery.capability,
					resolveBatch: delivery.resolveBatch,
					thread,
				}),
			)
		},
		ClickedCopy: ($) => {
			if ($.model.progress.pending) {
				return $.model
			}
			const { artifactId, fileName, thread } = $.props
			return $.evolve({ progress: beginArtifactFeedbackDelivery() }).run(
				CopyThread.make({ artifactId, fileName, thread }),
			)
		},
		CompletedDelivery: ($, { outcome }) => $.evolve({ progress: settleArtifactFeedbackDelivery(outcome) }),
	},
	view: (h, model) => {
		const { capability } = h.props.delivery
		const { pending, error } = model.progress
		if (capability.kind === 'copy') {
			return ThreadDeliveryControl(h, {
				capability,
				pending,
				error,
				onCopy: () => ArtifactThreadDeliveryMessage.ClickedCopy(),
			})
		}
		return ThreadDeliveryControl(h, {
			capability,
			pending,
			error,
			onDeliver: () => ArtifactThreadDeliveryMessage.ClickedDeliver(),
		})
	},
})
