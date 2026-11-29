import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Schema } from 'effect'

const SessionsEmptyStateMessage = UiSchema.TaggedEnum({
	ClickedCreateSession: {},
	ClickedOpenCommandPalette: {},
})

export const SessionsEmptyStateEvents = UiSchema.TaggedEnum({
	RequestedCreateSession: {},
	RequestedOpenCommandPalette: {},
})

export const SessionsEmptyState = Html.component({
	name: 'SessionsEmptyState',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: SessionsEmptyStateMessage,
	events: SessionsEmptyStateEvents,
}).make({
	init: () => ({}),
	update: {
		ClickedCreateSession: ($) => $.emit(SessionsEmptyStateEvents.RequestedCreateSession()),
		ClickedOpenCommandPalette: ($) => $.emit(SessionsEmptyStateEvents.RequestedOpenCommandPalette()),
	},
	view: (h) =>
		h.div.class('flex justify-center py-20 px-8').children(
			h.div.class('flex flex-col items-start w-full max-w-xl').children(
				h.h1.class('text-2xl font-semibold mb-8').children('Welcome'),
				h.div
					.class('text-sm text-muted-foreground mb-8 space-y-4')
					.children(
						h.p.children('Use Claude Code or Codex to solve hard problems in complex codebases.'),
						h.p.children(
							'Authenticate Codex with the HumanLayer CLI before starting your first Codex session.',
						),
						h.p.children('Create a session to get started.'),
					),
				h.div.class('flex gap-2').children(
					Button(h, { size: 'lg' })
						.on('click', () => SessionsEmptyStateMessage.ClickedCreateSession())
						.children(
							'Create Session ',
							h.kbd.class('ml-2 px-1.5 py-0.5 text-xs font-mono border rounded').children('C'),
						),
					Button(h, { variant: 'secondary', size: 'lg' })
						.on('click', () => SessionsEmptyStateMessage.ClickedOpenCommandPalette())
						.children(
							'Open command palette',
							' ',
							h.kbd.class('ml-2 px-1.5 py-0.5 text-xs font-mono border rounded').children('⌘+K'),
						),
				),
			),
		),
})
