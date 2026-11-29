import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Schema } from 'effect'
import { Archive } from 'lucide'

const ArchivedSessionsEmptyStateMessage = UiSchema.TaggedEnum({ ClickedViewAllSessions: {} })

export const ArchivedSessionsEmptyStateEvents = UiSchema.TaggedEnum({ RequestedNavigateBack: {} })

export const ArchivedSessionsEmptyState = Html.component({
	name: 'ArchivedSessionsEmptyState',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: ArchivedSessionsEmptyStateMessage,
	events: ArchivedSessionsEmptyStateEvents,
}).make({
	init: () => ({}),
	update: {
		ClickedViewAllSessions: ($) => $.emit(ArchivedSessionsEmptyStateEvents.RequestedNavigateBack()),
	},
	view: (h) =>
		h.div.class('flex flex-col items-center justify-center py-12 px-4 text-center').children(
			Icon(h, 'Archive', Archive, { class: 'h-12 w-12 text-muted-foreground mb-4' }),
			h.h3.class('text-lg font-semibold mb-2').children('No archived sessions'),
			h.p
				.class('text-sm text-muted-foreground mb-4 max-w-md')
				.children('Sessions you archive will appear here. Press ESC or click below to go back.'),
			Button(h, { variant: 'ghost' })
				.on('click', () => ArchivedSessionsEmptyStateMessage.ClickedViewAllSessions())
				.children('View all sessions'),
		),
})
