import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema, Stream } from 'effect'

import { viewportFileDropTargetStream } from '@/hooks/useViewportFileDropTarget.ui'

const ViewportFileDropOverlayMessage = UiSchema.TaggedEnum({
	ChangedIsDragging: { isDragging: Schema.Boolean },
})

// Draws the overlay while a file drag is over the window and some surface can take it, and nothing otherwise.
// Draw it as `ViewportFileDropOverlay(h, { props: {} })`.
export const ViewportFileDropOverlay = Html.component({
	name: 'ViewportFileDropOverlay',
	props: Schema.Struct({}),
	model: Schema.Struct({ isDragging: Schema.Boolean }),
	message: ViewportFileDropOverlayMessage,
}).make({
	init: () => ({ isDragging: false }),
	update: {
		ChangedIsDragging: ($, { isDragging }) => $.evolve({ isDragging }),
	},
	subscriptions: () => [
		Subscription.make(
			'viewport-file-drop-target',
			viewportFileDropTargetStream().pipe(
				Stream.map((isDragging) => ViewportFileDropOverlayMessage.ChangedIsDragging({ isDragging })),
			),
		),
	],
	view: (h, model) =>
		model.isDragging
			? h.div
					.class(
						'pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[color-mix(in_srgb,var(--terminal-accent)_10%,transparent)] p-4',
					)
					.children(
						h.div
							.class(
								'flex h-full w-full items-center justify-center rounded-lg border-2 border-dashed border-[var(--terminal-accent)]',
							)
							.children(
								h.span
									.class('font-mono text-sm uppercase tracking-wider text-[var(--terminal-accent)]')
									.children('Drop files here'),
							),
					)
			: h.text(''),
})
