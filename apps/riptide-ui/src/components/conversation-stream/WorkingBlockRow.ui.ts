import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { AgentPreview } from '@humanlayer/ui/components/conversation-stream/agent-preview.ui'
import { StatusBadge } from '@humanlayer/ui/components/conversation-stream/status-badge.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema, Stream } from 'effect'
import { ChevronDown } from 'lucide'

import { useExpansionStore } from '@/hooks/stores/expansionStore'
import { useFocusStore } from '@/hooks/stores/focusStore'

/** One subagent launched inside a working block, rendered as a tree line under the header. */
export interface WorkingBlockAgentLine {
	eventId: string
	name: string
	description: string
	isCompleted: boolean
	hasPendingApproval: boolean
}

/** A contiguous run of thinking/tool-call root events collapsed into one row. */
export interface WorkingBlock {
	/** Stable id (`work-<first event id>`); also used as the focus/navigation id. */
	id: string
	events: ConversationEvent[]
	toolCallCount: number
	durationMs: number
	latestToolCall: ConversationEvent | null
	agentLines: WorkingBlockAgentLine[]
	hasPendingApproval: boolean
}

function formatWorkedDuration(ms: number): string {
	const totalSeconds = Math.max(1, Math.round(ms / 1000))
	if (totalSeconds < 60) {
		return `${totalSeconds}s`
	}
	const minutes = Math.floor(totalSeconds / 60)
	return `${minutes}m ${totalSeconds % 60}s`
}

export const WorkingBlockRowProps = Schema.Struct({
	block: opaque<WorkingBlock>(),
	isExpanded: Schema.Boolean,
	/** True for the tail block of a running session: renders "Working…" plus the live tool call. */
	isActive: Schema.Boolean,
	// Read when a pointer enters or leaves the row, not while drawing. Without it keyboard-driven focus ignores the mouse.
	shouldIgnoreMouseEvent: Schema.optional(opaque<() => boolean>()),
})

const WorkingBlockRowMessage = UiSchema.TaggedEnum({
	ChangedFocusedEvent: { isFocused: Schema.Boolean },
	ChangedEditorFocus: { isEditorFocused: Schema.Boolean },
	ClickedRow: {},
	EnteredRow: {},
	LeftRow: {},
})

const ToggleWorkBlock = Command.make(
	'app/conversation-stream/ToggleWorkBlock',
	{ args: { blockId: Schema.String } },
	({ blockId }) =>
		Effect.sync(() => useExpansionStore.getState().toggleWorkBlock(blockId)).pipe(Effect.as(Component.noop)),
)

// Same guard as the other row types: while keyboard navigation owns focus, rows shifting under a stationary cursor
// must not steal or clear it.
const ignoreMouseByDefault = () => useFocusStore.getState().focusSource === 'keyboard'

const FocusWorkBlock = Command.make(
	'app/conversation-stream/FocusWorkBlock',
	{ args: { blockId: Schema.String, shouldIgnoreMouseEvent: Schema.optional(opaque<() => boolean>()) } },
	({ blockId, shouldIgnoreMouseEvent }) =>
		Effect.sync(() => {
			if ((shouldIgnoreMouseEvent ?? ignoreMouseByDefault)()) {
				return
			}
			useFocusStore.getState().setFocusedEventId(blockId, 'mouse')
		}).pipe(Effect.as(Component.noop)),
)

const UnfocusWorkBlock = Command.make(
	'app/conversation-stream/UnfocusWorkBlock',
	{ args: { shouldIgnoreMouseEvent: Schema.optional(opaque<() => boolean>()) } },
	({ shouldIgnoreMouseEvent }) =>
		Effect.sync(() => {
			if ((shouldIgnoreMouseEvent ?? ignoreMouseByDefault)()) {
				return
			}
			useFocusStore.getState().clearFocus()
		}).pipe(Effect.as(Component.noop)),
)

const agentLineBadge = <Msg>(h: Html.H<Msg>, line: WorkingBlockAgentLine, isActive: boolean) => {
	if (line.isCompleted) {
		return null
	}
	if (line.hasPendingApproval) {
		return StatusBadge(h, { status: 'pending' })
	}
	return isActive ? StatusBadge(h, { status: 'groupRunning' }) : null
}

/**
 * Collapsed header for a "working" block: a subtle one-liner ("Worked for Ns"),
 * the live latest tool call while the tail block is still running, and one tree
 * line per subagent. Expanding (click or h/l) reveals the constituent rows in
 * the same nested style as expanded agent groups.
 *
 * Draw it as `WorkingBlockRow(h, { props: { block, isExpanded, isActive, shouldIgnoreMouseEvent? } })`. It reads the
 * focus store itself and writes the focus and expansion stores on click and hover. Two rows of one block (the pinned
 * copy and the listed one) each need their own `key`.
 */
export const WorkingBlockRow = Html.component({
	name: 'WorkingBlockRow',
	props: WorkingBlockRowProps,
	model: Schema.Struct({ isFocused: Schema.Boolean, isEditorFocused: Schema.Boolean }),
	message: WorkingBlockRowMessage,
}).make({
	init: ($) => ({
		isFocused: useFocusStore.getState().focusedEventId === $.props.block.id,
		isEditorFocused: useFocusStore.getState().isEditorFocused,
	}),
	update: {
		ChangedFocusedEvent: ($, { isFocused }) => $.evolve({ isFocused }),
		ChangedEditorFocus: ($, { isEditorFocused }) => $.evolve({ isEditorFocused }),
		// Blocks with a pending approval are forced open so the approval UI stays actionable.
		ClickedRow: ($) =>
			$.props.block.hasPendingApproval ? $.model : $.run(ToggleWorkBlock.make({ blockId: $.props.block.id })),
		EnteredRow: ($) =>
			$.run(
				FocusWorkBlock.make({
					blockId: $.props.block.id,
					shouldIgnoreMouseEvent: $.props.shouldIgnoreMouseEvent,
				}),
			),
		LeftRow: ($) => $.run(UnfocusWorkBlock.make({ shouldIgnoreMouseEvent: $.props.shouldIgnoreMouseEvent })),
	},
	subscriptions: ({ props }) => [
		Subscription.make('focused-event', [props.block.id], ([blockId]) =>
			zustandStream(useFocusStore, (state) => state.focusedEventId === blockId).pipe(
				Stream.map((isFocused) => WorkingBlockRowMessage.ChangedFocusedEvent({ isFocused })),
			),
		),
		Subscription.make(
			'editor-focus',
			zustandStream(useFocusStore, (state) => state.isEditorFocused).pipe(
				Stream.map((isEditorFocused) => WorkingBlockRowMessage.ChangedEditorFocus({ isEditorFocused })),
			),
		),
	],
	view: (h, model) => {
		const { block, isExpanded, isActive } = h.props

		return h.div
			.class(
				cn(
					'group cursor-pointer border-l-2 px-4 py-3 transition-colors duration-200',
					// hover bg only while unfocused: :hover outranks the focus bg class,
					// so a cursor resting over the focused row would wipe its highlight.
					model.isFocused
						? cn(
								'bg-accent/5',
								model.isEditorFocused ? 'border-l-transparent' : 'border-l-[var(--terminal-accent)]',
							)
						: 'border-l-transparent hover:bg-muted/10',
				),
			)
			.attr('data-event-id', block.id)
			.attr('role', 'button')
			.attr('aria-expanded', String(isExpanded))
			.on('click', WorkingBlockRowMessage.ClickedRow())
			.on('mouseenter', WorkingBlockRowMessage.EnteredRow())
			.on('mouseleave', WorkingBlockRowMessage.LeftRow())
			.children(
				h.div.class('flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground').children(
					Icon(h, 'ChevronDown', ChevronDown, {
						class: cn('h-3 w-3 transition-transform', !isExpanded && '-rotate-90'),
					}),
					h.span.children(
						isActive
							? 'Working…'
							: [
									'Worked for ',
									h.span.class('normal-case').children(formatWorkedDuration(block.durationMs)),
								],
					),
					!isExpanded && block.toolCallCount > 0
						? h.span
								.class('text-muted-foreground/60 normal-case tracking-normal')
								.children(
									'· ',
									String(block.toolCallCount),
									' tool call',
									block.toolCallCount !== 1 ? 's' : '',
								)
						: null,
				),

				// Live preview of the most recent tool call while the block is still running
				isActive && !isExpanded && block.latestToolCall
					? h.div.class('pl-5 pt-1').children(
							AgentPreview(h, {
								latestEvent: block.latestToolCall,
								toolCallCount: block.toolCallCount,
							}),
						)
					: null,

				// One tree line per subagent launched inside this block
				!isExpanded && block.agentLines.length > 0
					? h.div.class('flex flex-col gap-0.5 pl-5 pt-1').children(
							block.agentLines.map((line, index) =>
								h.div
									.key(line.eventId)
									.class('flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground')
									.children(
										h.span
											.class('shrink-0 text-muted-foreground/50')
											.children(index === block.agentLines.length - 1 ? '└' : '├'),
										h.span.class('shrink-0 text-[var(--terminal-accent)]').children(line.name),
										line.description ? h.span.class('truncate').children(line.description) : null,
										agentLineBadge(h, line, isActive),
									),
							),
						)
					: null,
			)
	},
})
