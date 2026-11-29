import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema, Stream } from 'effect'

import { viewportFileDropTargetStream } from '@/hooks/useViewportFileDropTarget.ui'

const FileDropOverlayMessage = UiSchema.TaggedEnum({ ChangedIsDragging: { isDragging: Schema.Boolean } })

/** Shown while a file drag is over the window and a composer can take it; the drop lands anywhere. */
export const FileDropOverlay = Html.component({
	name: 'FileDropOverlay',
	props: Schema.Struct({}),
	model: Schema.Struct({ isDragging: Schema.Boolean }),
	message: FileDropOverlayMessage,
}).make({
	init: () => ({ isDragging: false }),
	update: {
		ChangedIsDragging: ($, { isDragging }) => $.evolve({ isDragging }),
	},
	subscriptions: () => [
		Subscription.make(
			'viewport-file-drop-target',
			viewportFileDropTargetStream().pipe(
				Stream.map((isDragging) => FileDropOverlayMessage.ChangedIsDragging({ isDragging })),
			),
		),
	],
	view: (h, model) =>
		model.isDragging
			? h.div
					.attrs({ 'aria-hidden': 'true' })
					.class('file-drop')
					.children(h.span.children('Drop files to attach'))
			: h.text(''),
})
