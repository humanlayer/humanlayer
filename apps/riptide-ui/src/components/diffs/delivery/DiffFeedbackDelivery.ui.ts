import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactDeliveryCapability, ArtifactDeliveryMode } from '@humanlayer/ui/artifact-viewer-v2'
import { BulkDeliveryControl } from '@humanlayer/ui/artifact-viewer-v2/delivery/BulkDeliveryControl.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

const DeliveryMode = Schema.Literals(['send', 'send-and-resolve'])

export const DiffFeedbackDeliveryProps = Schema.Struct({
	capability: opaque<ArtifactDeliveryCapability>(),
	mode: DeliveryMode,
	count: Schema.Number,
	pending: Schema.Boolean,
	error: Schema.NullOr(Schema.String),
	// `model.resolveSentComments !== null`.
	canResolveSentComments: Schema.Boolean,
})

export const DiffFeedbackDeliveryMessage = UiSchema.TaggedEnum({
	ClickedCopyAll: {},
	ClickedDeliverAll: { mode: DeliveryMode },
	PickedMode: { mode: DeliveryMode },
	ClickedResolveSentComments: {},
})

export const DiffFeedbackDeliveryEvents = UiSchema.TaggedEnum({
	RequestedCopyAll: {},
	RequestedDeliverAll: { mode: DeliveryMode },
	RequestedMode: { mode: DeliveryMode },
	RequestedResolveSentComments: {},
})

const toMode = (mode: typeof DeliveryMode.Type): ArtifactDeliveryMode => mode

/**
 * The bulk send control of a diff review, drawn where the caller puts it (React drew it through a portal into the
 * composer's tray slot, which the `.tsx` adapter still does). Draw it as
 * `DiffFeedbackDelivery(h, { props, onEmit })`; the control draws nothing while `count` is 0.
 */
export const DiffFeedbackDelivery = Html.component({
	name: 'DiffFeedbackDelivery',
	props: DiffFeedbackDeliveryProps,
	model: Schema.Struct({}),
	message: DiffFeedbackDeliveryMessage,
	events: DiffFeedbackDeliveryEvents,
	restore: false,
}).make({
	init: () => ({}),
	update: {
		ClickedCopyAll: ($) => $.emit(DiffFeedbackDeliveryEvents.RequestedCopyAll()),
		ClickedDeliverAll: ($, { mode }) => $.emit(DiffFeedbackDeliveryEvents.RequestedDeliverAll({ mode })),
		PickedMode: ($, { mode }) => $.emit(DiffFeedbackDeliveryEvents.RequestedMode({ mode })),
		ClickedResolveSentComments: ($) => $.emit(DiffFeedbackDeliveryEvents.RequestedResolveSentComments()),
	},
	view: (h) => {
		const { capability, mode, count, pending, error, canResolveSentComments } = h.props
		if (capability.kind === 'copy') {
			return BulkDeliveryControl(h, {
				capability,
				mode: toMode(mode),
				count,
				pending,
				error,
				onCopy: () => DiffFeedbackDeliveryMessage.ClickedCopyAll(),
				isNarrow: true,
				showShortcut: false,
			})
		}
		return BulkDeliveryControl(h, {
			capability,
			mode: toMode(mode),
			count,
			pending,
			error,
			onDeliver: (next) => DiffFeedbackDeliveryMessage.ClickedDeliverAll({ mode: next }),
			onModeChange: (next) => DiffFeedbackDeliveryMessage.PickedMode({ mode: next }),
			onResolveSentComments: canResolveSentComments
				? () => DiffFeedbackDeliveryMessage.ClickedResolveSentComments()
				: null,
			isNarrow: true,
			showShortcut: false,
		})
	},
})
