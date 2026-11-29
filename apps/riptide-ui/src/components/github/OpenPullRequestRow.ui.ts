import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Effect, Schema } from 'effect'
import { Check } from 'lucide'

import { cn } from '@/lib/utils'

// The sidebar can be 200px wide, where the label only fits on two lines.
const ROW_BUTTON = 'h-auto min-h-6 w-full whitespace-normal px-2 py-1 text-[11px] leading-tight'
const DEFAULT_BUTTON =
	'border-muted-foreground/50 bg-transparent text-foreground hover:bg-accent/10 hover:border-accent hover:text-accent'

const DeliveryKind = Schema.Literals(['send', 'queue', 'copy'])

const LABELS = {
	send: 'Open a draft PR',
	queue: 'Queue: open a draft PR',
	copy: 'Copy the prompt',
} as const

const NOTES = {
	send: 'agent drafts it and asks before pushing',
	queue: 'runs after the current turn',
	copy: 'no live session to send this to',
} as const

export const OpenPullRequestRowProps = Schema.Struct({
	kind: DeliveryKind,
	pending: Schema.Boolean,
	/** Holds a receipt in place of the button; the row stops rendering once the pull request lands. */
	sent: Schema.Boolean,
	error: Schema.NullOr(Schema.String),
})

export const OpenPullRequestRowModel = Schema.Struct({ instructions: Schema.NullOr(Schema.String) })

export const OpenPullRequestRowMessage = UiSchema.TaggedEnum({
	ClickedAddInstructions: {},
	UpdatedInstructions: { value: Schema.String },
	ClickedOpen: {},
})

export const OpenPullRequestRowEvents = UiSchema.TaggedEnum({
	RequestedOpenPullRequest: { instructions: Schema.NullOr(Schema.String) },
})

// React's `autoFocus`: the field takes focus as it mounts.
const FocusInstructions = Mount.make('FocusInstructions', {}, (node: HTMLInputElement) =>
	Effect.sync(() => node.focus()).pipe(Effect.as(Component.noop)),
)

/**
 * The bottom row of a branch with no pull request: the merge row's slot, holding the one control
 * that can end that state. It asks the session's agent rather than calling GitHub, because a pull
 * request needs a title and a description and those are the agent's to write.
 */
export const OpenPullRequestRow = Html.component({
	name: 'OpenPullRequestRow',
	props: OpenPullRequestRowProps,
	model: OpenPullRequestRowModel,
	message: OpenPullRequestRowMessage,
	events: OpenPullRequestRowEvents,
}).make({
	init: () => ({ instructions: null }),
	update: {
		ClickedAddInstructions: ($) => $.evolve({ instructions: '' }),
		UpdatedInstructions: ($, { value }) => $.evolve({ instructions: value }),
		ClickedOpen: ($) =>
			$.emit(OpenPullRequestRowEvents.RequestedOpenPullRequest({ instructions: $.model.instructions })),
	},
	view: (h, model) => {
		const { kind, pending, sent, error } = h.props
		const { instructions } = model
		if (sent) {
			return h.div
				.class('flex flex-col gap-1.5 px-1 pb-2 pt-1')
				.attr('data-testid', 'open-pull-request-row')
				.children(
					h.div
						.attrs({ role: 'status', 'data-testid': 'open-pull-request-sent' })
						.class(
							'flex items-center gap-1.5 border border-[var(--terminal-success)]/40 bg-[var(--terminal-success)]/10 px-2 py-1 text-[10px] leading-snug text-[var(--terminal-success)]',
						)
						.children(
							Icon(h, 'Check', Check, { class: 'h-3 w-3 shrink-0' }),
							'sent — waiting for the pull request',
						),
				)
		}

		return h.div
			.class('flex flex-col gap-1.5 px-1 pb-2 pt-1')
			.attr('data-testid', 'open-pull-request-row')
			.children(
				instructions === null
					? null
					: Input(h, { class: 'h-6 px-1.5 text-[11px]' })
							.attrs({
								placeholder: 'base on main, mention ENG-1481…',
								'aria-label': 'Instructions for the agent',
							})
							.value(instructions)
							.on('input', ({ value }) => OpenPullRequestRowMessage.UpdatedInstructions({ value }))
							.onMount(FocusInstructions()),
				Button(h, { size: 'xs', class: cn(ROW_BUTTON, DEFAULT_BUTTON) })
					.disabled(pending)
					.on('click', OpenPullRequestRowMessage.ClickedOpen())
					.attr('data-testid', 'open-pull-request-button')
					.children(pending ? 'Asking the agent…' : LABELS[kind]),
				h.div.class('text-center text-[10px] leading-snug text-muted-foreground').children(NOTES[kind]),
				instructions === null
					? h.button
							.attr('type', 'button')
							.on('click', OpenPullRequestRowMessage.ClickedAddInstructions())
							.class(
								'mx-auto font-mono text-[9px] uppercase tracking-wider text-muted-foreground hover:text-accent',
							)
							.children('+ add instructions')
					: null,
				error
					? h.div.attr('role', 'alert').class('text-[10px] leading-snug text-destructive').children(error)
					: null,
			)
	},
})
