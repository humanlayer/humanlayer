import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Textarea } from '@humanlayer/ui/components/textarea.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import {
	ChevronUp,
	Clock3,
	LoaderCircle,
	MessageCircleX,
	MessageSquareShare,
	Paperclip,
	Send,
	Square,
	X,
	Zap,
} from 'lucide'

export type MobileInputStatusTone = 'default' | 'accent' | 'success' | 'warning' | 'error' | 'muted'

/** 'queue' — the session is busy (running / waiting on an approval): the primary
 * action queues the message and a stop button offers interrupt. 'send' — normal
 * continue-session submit. */
export type MobileInputSubmitMode = 'send' | 'queue'

export type MobileInputControlTone = 'neutral' | 'accent' | 'success' | 'warning' | 'error'

/** A file attached to the composer, shown as a removable chip. */
export interface MobileInputAttachment {
	/** File-mention id (e.g. `@.humanlayer/tasks/<slug>/<file>`) — appended to the sent text. */
	id: string
	/** Display label (filename). */
	label: string
}

export const statusRailClasses: Record<MobileInputStatusTone, string> = {
	default: 'border-border',
	accent: 'border-[var(--terminal-accent)]',
	success: 'border-[var(--terminal-success)]',
	warning: 'border-[var(--terminal-warning)]',
	error: 'border-[var(--terminal-error)]',
	muted: 'border-muted-foreground/50',
}

export const statusToneClasses: Record<MobileInputStatusTone, string> = {
	default: 'text-foreground/80',
	accent: 'text-[var(--terminal-accent)]',
	success: 'text-[var(--terminal-success)]',
	warning: 'text-[var(--terminal-warning)]',
	error: 'text-[var(--terminal-error)]',
	muted: 'text-muted-foreground',
}

export const activeControlToneClasses: Record<MobileInputControlTone, string> = {
	neutral: 'border-border bg-muted/70 text-foreground',
	accent: 'border-[var(--terminal-accent)]/35 bg-[var(--terminal-accent)]/10 text-[var(--terminal-accent)]',
	success: 'border-[var(--terminal-success)]/35 bg-[var(--terminal-success)]/10 text-[var(--terminal-success)]',
	warning: 'border-[var(--terminal-warning)]/35 bg-[var(--terminal-warning)]/10 text-[var(--terminal-warning)]',
	error: 'border-[var(--terminal-error)]/35 bg-[var(--terminal-error)]/10 text-[var(--terminal-error)]',
}

export const errorButtonClasses =
	'border-[var(--terminal-error)]/35 bg-[var(--terminal-error)]/10 text-[var(--terminal-error)] hover:bg-[var(--terminal-error)]/15'
export const warningButtonClasses =
	'border-[var(--terminal-warning)]/35 bg-[var(--terminal-warning)]/10 text-[var(--terminal-warning)] hover:bg-[var(--terminal-warning)]/15'
export const accentButtonClasses =
	'border-[var(--terminal-accent)]/35 bg-[var(--terminal-accent)]/10 text-[var(--terminal-accent)] hover:bg-[var(--terminal-accent)]/15'
export const disabledButtonClasses = 'border-border bg-muted/50 text-muted-foreground hover:bg-muted/50'

export function getSubmitButtonClasses(
	canSubmit: boolean,
	denyMode: boolean,
	submitMode: MobileInputSubmitMode,
): string {
	if (!canSubmit) return disabledButtonClasses
	if (denyMode) return errorButtonClasses
	if (submitMode === 'queue') return warningButtonClasses
	return accentButtonClasses
}

export function getSubmitLabel(denyMode: boolean, submitMode: MobileInputSubmitMode): string {
	if (denyMode) return 'Deny with feedback'
	if (submitMode === 'queue') return 'Queue message'
	return 'Send message'
}

// A control of the rail along the bottom of the composer; `icon` is markup the caller draws and `onClick` returns the caller's message.
export interface MobileInputControlOf<Msg, R = never> {
	readonly id: string
	readonly label: string
	readonly icon: View.Input<Msg, R>
	readonly active?: boolean | undefined
	readonly disabled?: boolean | undefined
	readonly tone?: MobileInputControlTone | undefined
	readonly onClick: () => Msg | undefined
}

export interface MobileInputInput<Msg, R = never> {
	readonly value: string
	readonly onChange: (value: string) => Msg | undefined
	readonly onSend: () => Msg | undefined
	readonly placeholder?: string | undefined
	readonly disabled?: boolean | undefined
	readonly submitDisabled?: boolean | undefined
	readonly modelLabel?: string | undefined
	readonly onModelClick?: (() => Msg | undefined) | undefined
	readonly modelDisabled?: boolean | undefined
	readonly showEffort?: boolean | undefined
	readonly effortLabel?: string | undefined
	readonly onEffortClick?: (() => Msg | undefined) | undefined
	readonly effortDisabled?: boolean | undefined
	readonly showFastMode?: boolean | undefined
	readonly fastModeEnabled?: boolean | undefined
	readonly onFastModeToggle?: ((next: boolean) => Msg | undefined) | undefined
	readonly fastModeDisabled?: boolean | undefined
	readonly contextCounter?: View.Input<Msg, R> | undefined
	readonly infoRow?: View.Input<Msg, R> | undefined
	readonly statusLabel?: string | undefined
	readonly statusTone?: MobileInputStatusTone | undefined
	readonly controls?: ReadonlyArray<MobileInputControlOf<Msg, R>> | undefined
	readonly actionButtons?: View.Input<Msg, R> | undefined
	readonly submitMode?: MobileInputSubmitMode | undefined
	readonly attachments?: ReadonlyArray<MobileInputAttachment> | undefined
	readonly onRemoveAttachment?: ((id: string) => Msg | undefined) | undefined
	readonly pendingUploadCount?: number | undefined
	readonly onInterrupt?: (() => Msg | undefined) | undefined
	readonly interruptDisabled?: boolean | undefined
	readonly denyMode?: boolean | undefined
	readonly onCancelDeny?: (() => Msg | undefined) | undefined
	readonly commentsCount?: number | undefined
	readonly onSendComments?: (() => Msg | undefined) | undefined
	readonly sendCommentsDisabled?: boolean | undefined
}

// React's truthiness test on a ReactNode: nothing, false and '' render nothing.
const isPresent = (node: unknown) => node !== undefined && node !== null && node !== false && node !== ''

const SCROLL_ROW_CLASS =
	'flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden'

const submitIcon = <Msg>(h: Html.H<Msg>, denyMode: boolean, submitMode: MobileInputSubmitMode) => {
	if (denyMode) {
		return Icon(h, 'MessageCircleX', MessageCircleX, { class: 'h-3.5 w-3.5' })
	}
	if (submitMode === 'queue') {
		return Icon(h, 'Clock3', Clock3, { class: 'h-3.5 w-3.5' })
	}
	return Icon(h, 'Send', Send, { class: 'h-3.5 w-3.5' })
}

const Pill = <Msg>(h: Html.H<Msg>, className: string, disabled: boolean) =>
	Button(h, { variant: 'outline', size: 'sm', class: className }).disabled(disabled)

// Mobile message input: a textarea that grows with content, pills and controls around it. Cmd/Ctrl+Enter sends; plain Enter adds a newline.
// `MobileInput(h, { value, onChange: (value) => msg, onSend: () => msg, ... })`: every callback returns the caller's message, and the ReactNode props (`contextCounter`, `infoRow`, `actionButtons`, a control's `icon`) take builders.
export const MobileInput = <Msg, R = never>(h: Html.H<Msg>, input: MobileInputInput<Msg, R>) => {
	const {
		value,
		onChange,
		onSend,
		placeholder = 'Send a message…',
		disabled = false,
		submitDisabled = false,
		modelLabel,
		onModelClick,
		modelDisabled = false,
		showEffort = false,
		effortLabel,
		onEffortClick,
		effortDisabled = false,
		showFastMode = false,
		fastModeEnabled = false,
		onFastModeToggle,
		fastModeDisabled = false,
		contextCounter,
		infoRow,
		statusLabel,
		statusTone = 'default',
		controls = [],
		actionButtons,
		submitMode = 'send',
		attachments = [],
		onRemoveAttachment,
		pendingUploadCount = 0,
		onInterrupt,
		interruptDisabled = false,
		denyMode = false,
		onCancelDeny,
		commentsCount = 0,
		onSendComments,
		sendCommentsDisabled = false,
	} = input

	const trimmedValue = value.trim()
	// An attachment counts as content, so a file can be sent without typed text.
	// Deny feedback requires typed text (matching desktop's DENY button).
	const hasContent = trimmedValue.length > 0 || attachments.length > 0
	const canSubmit = !submitDisabled && (denyMode ? trimmedValue.length > 0 : hasContent)

	// While the session is busy (queue mode), a stop button sits next to the clock.
	const showInterruptButton = !denyMode && submitMode === 'queue' && !!onInterrupt

	// Send-comments-and-resolve affordance: only when unresolved comments exist.
	const showCommentsButton = !denyMode && !!onSendComments && commentsCount > 0
	const showModelRow = !denyMode && !!modelLabel && !!onModelClick
	const showEffortPill = !denyMode && showEffort && !!onEffortClick
	const showFastModePill = !denyMode && showFastMode && !!onFastModeToggle
	const showContextCounter = !denyMode && isPresent(contextCounter)
	const showHeaderRow = !!statusLabel || showModelRow || showEffortPill || showFastModePill || showContextCounter
	const hasInfoRow = isPresent(infoRow) && !denyMode
	const hasAttachments = attachments.length > 0 && !denyMode
	const submitButtonClasses = getSubmitButtonClasses(canSubmit, denyMode, submitMode)
	const submitLabel = getSubmitLabel(denyMode, submitMode)

	const resolvedPlaceholder = denyMode ? 'Tell Claude what to do differently (optional)…' : placeholder

	const header =
		showHeaderRow &&
		h.div.class('flex flex-wrap items-center gap-2 pb-2').children(
			statusLabel &&
				h.span
					.class(cn('text-[10px] uppercase tracking-[0.18em]', statusToneClasses[statusTone]))
					.children(statusLabel),
			!denyMode &&
				modelLabel &&
				onModelClick &&
				Pill(
					h,
					"relative h-8 max-w-[55%] gap-1 rounded-none border-muted-foreground/30 px-2 py-0 text-xs font-medium after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-['']",
					modelDisabled,
				)
					.on('click', () => onModelClick())
					.children(
						h.span.class('truncate').children(modelLabel),
						Icon(h, 'ChevronUp', ChevronUp, { class: 'h-3 w-3 shrink-0' }),
					),
			!denyMode &&
				showEffort &&
				onEffortClick &&
				Pill(
					h,
					"relative h-8 gap-1 rounded-none border-muted-foreground/30 px-2 py-0 text-xs font-medium uppercase after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-['']",
					effortDisabled,
				)
					.on('click', () => onEffortClick())
					.children(
						h.span.class('truncate').children(effortLabel || 'EFFORT'),
						Icon(h, 'ChevronUp', ChevronUp, { class: 'h-3 w-3 shrink-0' }),
					),
			!denyMode &&
				showFastMode &&
				onFastModeToggle &&
				Button(h, {
					variant: 'outline',
					size: 'sm',
					class: cn(
						'relative h-8 gap-1 rounded-none border-muted-foreground/30 px-2 py-0 text-xs font-medium uppercase',
						"after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-['']",
						fastModeEnabled &&
							!fastModeDisabled &&
							'border-[var(--terminal-warning)]/35 bg-[var(--terminal-warning)]/10 text-[var(--terminal-warning)] hover:bg-[var(--terminal-warning)]/15 hover:text-[var(--terminal-warning)]',
					),
				})
					.disabled(fastModeDisabled)
					.attrs({
						'aria-pressed': String(fastModeEnabled),
						'aria-label': `Fast Mode: ${fastModeEnabled ? 'Enabled' : 'Disabled'}`,
					})
					.on('click', () => onFastModeToggle(!fastModeEnabled))
					.children(
						Icon(h, 'Zap', Zap, {
							class: cn('h-3 w-3 shrink-0', fastModeEnabled && !fastModeDisabled && 'fill-current'),
						}),
						h.span.class('truncate').children('Fast'),
					),
			showContextCounter &&
				h.div.class('ml-auto flex min-w-0 shrink items-center justify-end').children(contextCounter),
		)

	const attachmentsRow =
		hasAttachments &&
		h.div.class('flex flex-wrap items-center gap-1.5 pb-2').children(
			attachments.map((attachment) =>
				h.span
					.key(attachment.id)
					.class(
						'inline-flex items-center gap-1 rounded-none border border-muted-foreground/30 bg-muted/40 px-1.5 py-0.5 text-xs text-foreground',
					)
					.children(
						Icon(h, 'Paperclip', Paperclip, { class: 'h-3 w-3 shrink-0 text-muted-foreground' }),
						h.span.class('max-w-[140px] truncate').children(attachment.label),
						onRemoveAttachment &&
							h.button
								.attrs({ type: 'button', 'aria-label': `Remove ${attachment.label}` })
								.class(
									'ml-0.5 -my-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-none text-muted-foreground hover:text-foreground',
								)
								.on('click', () => onRemoveAttachment(attachment.id))
								.children(Icon(h, 'X', X, { class: 'h-3 w-3' })),
					),
			),
		)

	const leadingContent = () => {
		if (denyMode && onCancelDeny) {
			return Button(h, { variant: 'outline', size: 'sm', class: 'h-8 shrink-0 rounded-none px-3 text-xs' })
				.on('click', () => onCancelDeny())
				.children('Cancel')
		}
		if (!denyMode && isPresent(actionButtons)) {
			return h.div.class(SCROLL_ROW_CLASS).children(actionButtons)
		}
		if (!denyMode && controls.length > 0) {
			return h.div.class(SCROLL_ROW_CLASS).children(
				controls.map((control) =>
					Button(h, {
						variant: 'ghost',
						size: 'icon',
						class: cn(
							'relative h-8 w-8 shrink-0 rounded-none border border-transparent',
							"after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-['']",
							'bg-transparent text-muted-foreground hover:bg-muted/40 hover:text-foreground',
							control.active && activeControlToneClasses[control.tone ?? 'neutral'],
						),
					})
						.key(control.id)
						.disabled(control.disabled ?? false)
						.attr('aria-label', control.label)
						.on('click', () => control.onClick())
						.children(control.icon, h.span.class('sr-only').children(control.label)),
				),
			)
		}
		return h.div.class('flex-1')
	}

	const footer = h.div.class('flex items-center justify-between gap-2 pt-2').children(
		leadingContent(),
		showCommentsButton &&
			Button(h, {
				class: cn(
					'relative h-8 shrink-0 gap-1 rounded-none border px-2 text-xs shadow-none transition-colors',
					"after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-['']",
					sendCommentsDisabled ? disabledButtonClasses : accentButtonClasses,
				),
			})
				.disabled(sendCommentsDisabled)
				.attr(
					'aria-label',
					`Send ${commentsCount} unresolved comment${commentsCount === 1 ? '' : 's'} & resolve`,
				)
				.on('click', () => onSendComments?.())
				.children(
					Icon(h, 'MessageSquareShare', MessageSquareShare, { class: 'h-3.5 w-3.5' }),
					String(commentsCount),
				),
		showInterruptButton &&
			Button(h, {
				size: 'icon',
				class: cn(
					'relative h-8 w-8 shrink-0 rounded-none border shadow-none transition-colors',
					"after:absolute after:left-1/2 after:top-1/2 after:h-11 after:w-11 after:-translate-x-1/2 after:-translate-y-1/2 after:content-['']",
					interruptDisabled ? disabledButtonClasses : errorButtonClasses,
				),
			})
				.disabled(interruptDisabled)
				.attrs({ 'aria-label': 'Interrupt session', title: 'Interrupt (keeps your draft)' })
				.on('click', () => onInterrupt?.())
				.children(Icon(h, 'Square', Square, { class: 'h-3.5 w-3.5 fill-current' })),
		Button(h, {
			size: 'icon',
			class: cn(
				'relative h-8 w-8 shrink-0 rounded-none border shadow-none transition-colors',
				"after:absolute after:left-1/2 after:top-1/2 after:h-11 after:w-11 after:-translate-x-1/2 after:-translate-y-1/2 after:content-['']",
				submitButtonClasses,
			),
		})
			.disabled(!canSubmit)
			.attr('aria-label', submitLabel)
			.on('click', () => onSend())
			.children(submitIcon(h, denyMode, submitMode)),
	)

	return h.div.class('shrink-0 border-t border-border bg-background').children(
		h.div.class('px-2 pt-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)]').children(
			h.div.class(cn('border-l-2 pl-2 pr-2', statusRailClasses[statusTone])).children(
				header,
				hasInfoRow && h.div.class('flex flex-wrap items-center gap-1.5 pb-2').children(infoRow),
				attachmentsRow,
				pendingUploadCount > 0 &&
					!denyMode &&
					h.div
						.class('flex items-center gap-1.5 pb-2 text-xs text-muted-foreground')
						.children(
							Icon(h, 'LoaderCircle', LoaderCircle, { class: 'h-3 w-3 shrink-0 animate-spin' }),
							`Uploading ${pendingUploadCount} ${pendingUploadCount === 1 ? 'file' : 'files'}…`,
						),
				Textarea(h, {
					class: cn(
						'min-h-[56px] max-h-[160px] resize-none border-0 bg-transparent px-0 py-0 text-base leading-6 shadow-none focus-visible:ring-0',
						'rounded-none dark:bg-transparent',
						'disabled:cursor-not-allowed disabled:opacity-50',
						'overflow-y-auto',
					),
				})
					.value(value)
					.disabled(disabled)
					.attrs({
						placeholder: resolvedPlaceholder,
						rows: '1',
						'aria-label': denyMode ? 'Deny feedback' : 'Message input',
					})
					.style({ height: 'auto', fieldSizing: 'content' })
					.on('input', ({ value: next }) => onChange(next))
					.on(
						'keydown',
						({ key, meta, ctrl }) =>
							key === 'Enter' && (meta || ctrl) && canSubmit ? onSend() : undefined,
						{ preventDefault: true },
					),
				footer,
			),
		),
	)
}
