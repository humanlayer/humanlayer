import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '@humanlayer/ui/components/avatar.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { getInitials } from '@humanlayer/ui/lib/comment-utils'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema, Stream } from 'effect'
import { ArrowUp } from 'lucide'

import { toCommentDocJson } from '@/utils/mobile-comment-doc'

export const MobileCommentComposerProps = Schema.Struct({
	/** Controlled value, owned by the caller (which may persist it as a draft). */
	value: Schema.String,
	placeholder: Schema.optional(Schema.String),
	ariaLabel: Schema.optional(Schema.String),
	autoFocus: Schema.optional(Schema.Boolean),
	authorDisplayName: Schema.optional(Schema.String),
	authorAvatarUrl: Schema.optional(Schema.String),
	className: Schema.optional(Schema.String),
})

export const MobileCommentComposerEvents = UiSchema.TaggedEnum({
	Changed: { value: Schema.String },
	Submitted: { contentText: Schema.String, contentJson: Schema.String },
})

const MobileCommentComposerMessage = UiSchema.TaggedEnum({
	UpdatedValue: { value: Schema.String },
	RequestedSubmit: {},
})

// Focus once `autoFocus` is true (on mount, or when it turns true), with the cursor at the end.
const FocusTextareaAtEnd = Mount.make(
	'FocusTextareaAtEnd',
	{ args: { autoFocus: Schema.Boolean } },
	(element: HTMLTextAreaElement, _args, changes) =>
		Stream.runForEach(changes, ({ autoFocus }) =>
			Effect.sync(() => {
				if (autoFocus) {
					element.focus()
					const length = element.value.length
					element.setSelectionRange(length, length)
				}
			}),
		).pipe(Effect.as(Component.noop)),
)

// Notion-style single-row comment composer: avatar, borderless growing textarea (16px to avoid iOS zoom-on-focus), and a send arrow that lights up once there is content.
export const MobileCommentComposer = Html.component({
	name: 'MobileCommentComposer',
	props: MobileCommentComposerProps,
	model: Schema.Struct({}),
	message: MobileCommentComposerMessage,
	events: MobileCommentComposerEvents,
}).make({
	init: () => ({}),
	update: {
		UpdatedValue: ($, { value }) => $.emit(MobileCommentComposerEvents.Changed({ value })),
		RequestedSubmit: ($) => {
			const trimmed = $.props.value.trim()
			return trimmed
				? $.emit(
						MobileCommentComposerEvents.Submitted({
							contentText: trimmed,
							contentJson: toCommentDocJson(trimmed),
						}),
					)
				: $.model
		},
	},
	view: (h) => {
		const { value, authorDisplayName, authorAvatarUrl, className } = h.props
		const canSubmit = value.trim().length > 0
		return h.div.class(cn('flex items-center gap-2', className)).children(
			Avatar(h, {
				props: { src: authorAvatarUrl ?? '' },
				view: (avatar) =>
					AvatarRoot(h, avatar, { class: 'size-5 shrink-0' }).children(
						AvatarImage(h, avatar, {
							alt: authorDisplayName ?? 'You',
							class: 'absolute inset-0 object-cover',
						}),
						AvatarFallback(h, avatar, { class: 'text-[8px]' })?.children(
							getInitials(authorDisplayName ?? 'You'),
						),
					),
			}),
			h.textarea
				.value(value)
				.attr('rows', '1')
				.attr('placeholder', h.props.placeholder ?? 'Reply...')
				.attr('aria-label', h.props.ariaLabel ?? 'Comment text')
				.class(
					'field-sizing-content min-h-11 min-w-0 flex-1 resize-none border-0 bg-transparent py-2.5 text-base placeholder:text-muted-foreground/50 focus:outline-none',
				)
				.on('input', ({ value: next }) => MobileCommentComposerMessage.UpdatedValue({ value: next }))
				.on(
					'keydown',
					({ key, meta, ctrl }) =>
						key === 'Enter' && (meta || ctrl) ? MobileCommentComposerMessage.RequestedSubmit() : undefined,
					{ preventDefault: true },
				)
				.onMount(FocusTextareaAtEnd({ autoFocus: h.props.autoFocus ?? false })),
			h.button
				.attr('type', 'button')
				.attr('aria-label', 'Comment')
				.disabled(!canSubmit)
				.class(
					cn(
						'flex size-11 shrink-0 items-center justify-center transition-colors',
						canSubmit ? 'text-foreground' : 'text-muted-foreground/40',
					),
				)
				.on('click', MobileCommentComposerMessage.RequestedSubmit())
				.children(Icon(h, 'ArrowUp', ArrowUp, { class: 'h-4 w-4' })),
		)
	},
})
