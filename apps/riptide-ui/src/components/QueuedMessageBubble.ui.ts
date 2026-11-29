import { Command, Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '@humanlayer/ui/components/avatar.ui'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Textarea } from '@humanlayer/ui/components/textarea.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema, Stream } from 'effect'
import { Check, Clock, Copy, Pencil, Send, X } from 'lucide'
import { toast } from 'sonner'

export const QueuedMessageBubbleProps = Schema.Struct({
	content: Schema.String,
	capabilities: Schema.Struct({
		canDelete: Schema.Boolean,
		canSendNow: Schema.Boolean,
		canEdit: Schema.Boolean,
	}),
	sender: Schema.optional(
		Schema.Struct({
			displayName: Schema.String,
			initials: Schema.String,
			profilePictureUrl: Schema.optional(Schema.String),
		}),
	),
	showSenderName: Schema.Boolean,
})

// The message id stays with the caller, which knows it: it maps each event to `onDelete(id)`, `onSendNow(id)` or `onEdit(id, content)`.
export const QueuedMessageBubbleEvents = UiSchema.TaggedEnum({
	RequestedDelete: {},
	RequestedSendNow: {},
	RequestedEdit: { content: Schema.String },
})

const QueuedMessageBubbleMessage = UiSchema.TaggedEnum({
	ClickedCopy: {},
	ClickedEdit: {},
	ClickedSendNow: {},
	ClickedDelete: {},
	ToggledExpanded: {},
	UpdatedDraft: { value: Schema.String },
	RequestedSaveEdit: {},
	RequestedCancelEdit: {},
	MeasuredContent: { clamped: Schema.Boolean },
})

// `useCopyToClipboard`: the clipboard API, or a hidden textarea when it is missing or rejects.
const oldSchoolCopy = (text: string) => {
	const tempTextArea = document.createElement('textarea')
	tempTextArea.value = text
	document.body.appendChild(tempTextArea)
	tempTextArea.select()
	document.execCommand('copy')
	document.body.removeChild(tempTextArea)
}

const CopyMessage = Command.make(
	'app/queued-message-bubble/CopyMessage',
	{ args: { content: Schema.String } },
	({ content }) =>
		Effect.sync(() => {
			toast.success('Copied to clipboard')
		}).pipe(
			Effect.andThen(
				Effect.tryPromise(() => {
					if (navigator.clipboard?.writeText === undefined) {
						return Promise.reject(new Error('writeText not supported'))
					}
					return navigator.clipboard.writeText(content)
				}),
			),
			Effect.catchCause(() => Effect.sync(() => oldSchoolCopy(content))),
			Effect.as(Component.noop),
		),
)

// Whether the clamped paragraph hides text, measured on mount and whenever its text or expansion changes (the React callback ref did, on each render).
const MeasureContentOverflow = Mount.makeStream(
	'MeasureContentOverflow',
	{ args: { content: Schema.String, expanded: Schema.Boolean } },
	(node: HTMLParagraphElement, _args, changes) =>
		changes.pipe(Stream.map(() => node.scrollHeight > node.clientHeight)),
)

// `autoFocus` on the edit field.
const FocusDraft = Mount.make('FocusDraft', {}, (node: HTMLTextAreaElement) =>
	Effect.sync(() => node.focus()).pipe(Effect.as(Component.noop)),
)

const draftKeyMessage = ({
	key,
	ctrl,
	meta,
}: {
	readonly key: string
	readonly ctrl: boolean
	readonly meta: boolean
}) => {
	if (key === 'Enter' && (meta || ctrl)) {
		return QueuedMessageBubbleMessage.RequestedSaveEdit()
	}
	return key === 'Escape' ? QueuedMessageBubbleMessage.RequestedCancelEdit() : undefined
}

// Draw it as `QueuedMessageBubble(h, { key: id, props, onEmit: { RequestedDelete: () => ..., RequestedSendNow: () => ..., RequestedEdit: ({ content }) => ... } })`.
export const QueuedMessageBubble = Html.component({
	name: 'QueuedMessageBubble',
	props: QueuedMessageBubbleProps,
	model: Schema.Struct({
		isExpanded: Schema.Boolean,
		isClamped: Schema.Boolean,
		isEditing: Schema.Boolean,
		draftContent: Schema.String,
	}),
	message: QueuedMessageBubbleMessage,
	events: QueuedMessageBubbleEvents,
}).make({
	// draftContent is seeded from `content` when editing starts, so the initial value is irrelevant.
	init: () => ({ isExpanded: false, isClamped: false, isEditing: false, draftContent: '' }),
	update: {
		ClickedCopy: ($) => $.run(CopyMessage.make({ content: $.props.content })),
		ClickedEdit: ($) => $.evolve({ draftContent: $.props.content, isEditing: true }),
		ClickedSendNow: ($) => $.emit(QueuedMessageBubbleEvents.RequestedSendNow()),
		ClickedDelete: ($) => $.emit(QueuedMessageBubbleEvents.RequestedDelete()),
		ToggledExpanded: ($) => $.evolve({ isExpanded: (isExpanded) => !isExpanded }),
		UpdatedDraft: ($, { value }) => $.evolve({ draftContent: value }),
		RequestedSaveEdit: ($) => {
			const trimmed = $.model.draftContent.trim()
			if (!trimmed) {
				return $.model
			}
			const next = $.evolve({ isEditing: false })
			return trimmed !== $.props.content
				? next.emit(QueuedMessageBubbleEvents.RequestedEdit({ content: trimmed }))
				: next
		},
		RequestedCancelEdit: ($) => $.evolve({ isEditing: false, draftContent: $.props.content }),
		MeasuredContent: ($, { clamped }) => $.evolve({ isClamped: clamped }),
	},
	view: (h, model) => {
		const { content, capabilities, sender, showSenderName } = h.props
		const { isExpanded, isClamped, isEditing, draftContent } = model

		const iconAction = (input: {
			readonly key: string
			readonly icon: ReturnType<typeof Icon<typeof QueuedMessageBubbleMessage.Type>>
			readonly label: string
			readonly tooltip: string
			readonly message: typeof QueuedMessageBubbleMessage.Type
			readonly disabled?: boolean
		}) =>
			Tooltip(h, {
				key: input.key,
				props: {},
				view: (tooltip) =>
					TooltipTrigger(
						tooltip,
						Button(h, { variant: 'ghost', size: 'icon', class: 'h-5 w-5' })
							.disabled(input.disabled === true)
							.on('click', input.message)
							.attr('aria-label', input.label),
					).children(input.icon, TooltipContent(h, tooltip, { children: [input.tooltip] })),
			})

		const leading = sender
			? Avatar(h, {
					props: { src: sender.profilePictureUrl },
					view: (avatar) =>
						AvatarRoot(h, avatar, { class: 'mt-0.5 h-5 w-5 shrink-0' })
							.attr('title', sender.displayName)
							.children(
								AvatarImage(h, avatar, { alt: sender.displayName }),
								AvatarFallback(h, avatar, { class: 'text-[9px]' })?.children(sender.initials),
							),
				})
			: Icon(h, 'Clock', Clock, { class: 'mt-0.5 h-4 w-4 shrink-0 text-muted-foreground' })

		const body = isEditing
			? Textarea(h, { class: 'min-h-8 px-2 py-1 text-sm md:text-sm' })
					.key('draft')
					.value(draftContent)
					.onMount(FocusDraft())
					.on('input', ({ value }) => QueuedMessageBubbleMessage.UpdatedDraft({ value }))
					.on('keydown', draftKeyMessage, { preventDefault: true })
			: [
					h.p
						.key('content')
						.class(
							cn(
								'text-sm text-muted-foreground whitespace-pre-wrap break-words',
								!isExpanded && 'line-clamp-1',
							),
						)
						.onMount(
							MeasureContentOverflow({ content, expanded: isExpanded }).pipe(
								Mount.map((clamped) => QueuedMessageBubbleMessage.MeasuredContent({ clamped })),
							),
						)
						.children(content),
					(isClamped || isExpanded) &&
						h.button
							.key('toggle')
							.attrs({ type: 'button' })
							.class(
								'text-xs text-accent cursor-pointer hover:underline hover:text-accent/80 transition-colors mt-1',
							)
							.on('click', QueuedMessageBubbleMessage.ToggledExpanded())
							.children(isExpanded ? 'Show less' : 'Show more'),
				]

		const actions = isEditing
			? [
					iconAction({
						key: 'save',
						icon: Icon(h, 'Check', Check, { class: 'h-3 w-3' }),
						label: 'Save changes',
						tooltip: 'Save changes',
						message: QueuedMessageBubbleMessage.RequestedSaveEdit(),
						disabled: !draftContent.trim(),
					}),
					iconAction({
						key: 'cancel',
						icon: Icon(h, 'X', X, { class: 'h-3 w-3' }),
						label: 'Cancel editing',
						tooltip: 'Cancel editing',
						message: QueuedMessageBubbleMessage.RequestedCancelEdit(),
					}),
				]
			: [
					Badge(h, { variant: 'outline', class: 'text-xs text-muted-foreground' }).children('Queued'),
					iconAction({
						key: 'copy',
						icon: Icon(h, 'Copy', Copy, { class: 'h-3 w-3' }),
						label: 'Copy message',
						tooltip: 'Copy message',
						message: QueuedMessageBubbleMessage.ClickedCopy(),
					}),
					capabilities.canEdit &&
						iconAction({
							key: 'edit',
							icon: Icon(h, 'Pencil', Pencil, { class: 'h-3 w-3' }),
							label: 'Edit queued message',
							tooltip: 'Edit message',
							message: QueuedMessageBubbleMessage.ClickedEdit(),
						}),
					capabilities.canSendNow &&
						iconAction({
							key: 'send-now',
							icon: Icon(h, 'Send', Send, { class: 'h-3 w-3' }),
							label: 'Send queued message now',
							tooltip: 'Interrupt & send now',
							message: QueuedMessageBubbleMessage.ClickedSendNow(),
						}),
					capabilities.canDelete &&
						iconAction({
							key: 'delete',
							icon: Icon(h, 'X', X, { class: 'h-3 w-3' }),
							label: 'Remove queued message',
							tooltip: 'Remove from queue',
							message: QueuedMessageBubbleMessage.ClickedDelete(),
						}),
				]

		return h.div
			.class(
				'group flex items-start gap-2 rounded-md border border-dashed border-muted-foreground/30 bg-muted/30 px-3 py-2',
			)
			.children(
				leading,
				h.div
					.class('min-w-0 flex-1')
					.children(
						showSenderName &&
							sender &&
							h.div
								.attrs({ 'data-testid': 'queued-message-sender-name' })
								.class('mb-0.5 text-xs font-medium text-muted-foreground')
								.children(sender.displayName),
						body,
					),
				h.div.class('flex shrink-0 items-center gap-1.5').children(actions),
			)
	},
})
