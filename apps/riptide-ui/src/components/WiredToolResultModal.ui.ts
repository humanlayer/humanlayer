import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { ToolResultModal } from '@humanlayer/ui/components/conversation-stream/tool-result-modal.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'

import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

const SCOPES = [HOTKEY_SCOPES.TOOL_RESULT_MODAL]

// How far j/k and the arrows scroll the modal's viewport.
const SCROLL_STEP_PX = 100

export const WiredToolResultModalProps = Schema.Struct({
	/** The tool call event (contains tool name and input parameters) */
	toolCall: opaque<ConversationEvent | null>(),
	/** The tool result event (contains output/result) */
	toolResult: opaque<ConversationEvent | null>(),
	/** Working directory for relative file path display */
	workingDir: Schema.optional(Schema.String),
	// React's `onOpenFile` was optional: the modal draws a file path as a button only when it was given.
	canOpenFile: Schema.optional(Schema.Boolean),
})

export const WiredToolResultModalEvents = UiSchema.TaggedEnum({
	// `onClose`, once the modal has been asked to close by the button, a press outside, `i` or Escape.
	RequestedClose: {},
	// `onOpenFile(filePath)`.
	RequestedOpenFile: { filePath: Schema.String },
})

const WiredToolResultModalMessage = UiSchema.TaggedEnum({
	RecordedFocusOrigin: { element: opaque<Element | null>() },
	PressedScrollDown: {},
	PressedScrollUp: {},
	PressedCloseKey: {},
	RequestedCloseToolResult: {},
	RequestedOpenToolResultFile: { filePath: Schema.String },
})

// The ScrollArea viewport, found by its data attribute as the hotkey callbacks found it.
const ScrollViewport = Command.make(
	'app/tool-result-modal/ScrollViewport',
	{ args: { delta: Schema.Number } },
	({ delta }) =>
		Effect.sync(() => {
			const viewport = document.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]')
			if (viewport) {
				viewport.scrollTop += delta
			}
		}).pipe(Effect.as(Component.noop)),
)

// Restore focus after a microtask to avoid race conditions.
const RestoreFocus = Command.make(
	'app/tool-result-modal/RestoreFocus',
	{ args: { element: opaque<Element | null>() } },
	({ element }) =>
		Effect.sleep(0).pipe(
			Effect.andThen(
				Effect.sync(() => {
					if (element instanceof HTMLElement) {
						element.focus()
					}
				}),
			),
			Effect.as(Component.noop),
		),
)

// Wired version of ToolResultModal with hotkey support and scope isolation:
// - the hotkey scope boundary for scope isolation
// - j/k and ↓/↑ for scrolling
// - i and ESC for closing
// - focus preservation on close
// Draw it as `WiredToolResultModal(h, { props: { toolCall, toolResult, workingDir?, canOpenFile? }, onEmit: { RequestedClose, RequestedOpenFile } })`.
// React's `renderFileLink` render prop has no counterpart: its one caller left it out.
export const WiredToolResultModal = Html.component({
	name: 'WiredToolResultModal',
	props: WiredToolResultModalProps,
	model: Schema.Struct({ previousFocus: opaque<Element | null>() }),
	message: WiredToolResultModalMessage,
	events: WiredToolResultModalEvents,
	restore: false,
}).make({
	init: () => ({ previousFocus: null }),
	update: {
		RecordedFocusOrigin: ($, { element }) => $.evolve({ previousFocus: element }),
		PressedScrollDown: ($) => $.evolve({}).run(ScrollViewport.make({ delta: SCROLL_STEP_PX })),
		PressedScrollUp: ($) => $.evolve({}).run(ScrollViewport.make({ delta: -SCROLL_STEP_PX })),
		PressedCloseKey: ($) =>
			$.evolve({})
				.emit(WiredToolResultModalEvents.RequestedClose())
				.run(RestoreFocus.make({ element: $.model.previousFocus })),
		RequestedCloseToolResult: ($) =>
			$.evolve({})
				.emit(WiredToolResultModalEvents.RequestedClose())
				.run(RestoreFocus.make({ element: $.model.previousFocus })),
		RequestedOpenToolResultFile: ($, { filePath }) =>
			$.emit(WiredToolResultModalEvents.RequestedOpenFile({ filePath })),
	},
	subscriptions: ({ props }) => {
		const isOpen = !!(props.toolResult || props.toolCall)
		return [
			// Store the focused element when the modal opens for restoration on close.
			isOpen &&
				Subscription.make(
					'focus-origin',
					Stream.suspend(() =>
						Stream.make(
							WiredToolResultModalMessage.RecordedFocusOrigin({ element: document.activeElement }),
						),
					),
				),
			isOpen &&
				Subscription.make(
					'scope',
					hotkeyScopeStream({
						scope: HOTKEY_SCOPES.TOOL_RESULT_MODAL,
						rootScopeDisabled: true,
						componentName: 'WiredToolResultModal',
					}),
				),
			// Handle j/k and arrow key navigation for scrolling.
			isOpen &&
				Subscription.make(
					'scroll-down',
					hotkeyStream('j,down', {
						enableOnFormTags: true,
						preventDefault: true,
						stopPropagation: true,
						scopes: SCOPES,
					}).pipe(Stream.map(() => WiredToolResultModalMessage.PressedScrollDown())),
				),
			isOpen &&
				Subscription.make(
					'scroll-up',
					hotkeyStream('k,up', {
						enableOnFormTags: true,
						preventDefault: true,
						stopPropagation: true,
						scopes: SCOPES,
					}).pipe(Stream.map(() => WiredToolResultModalMessage.PressedScrollUp())),
				),
			// Handle escape and 'i' key to close.
			isOpen &&
				Subscription.make(
					'close',
					hotkeyStream('escape,i', { scopes: SCOPES, preventDefault: true, stopPropagation: true }).pipe(
						Stream.map(() => WiredToolResultModalMessage.PressedCloseKey()),
					),
				),
		]
	},
	view: (h) => {
		const { toolCall, toolResult, workingDir, canOpenFile } = h.props
		if (!(toolResult || toolCall)) {
			return h.text('')
		}
		const key = (label: string) => h.kbd.class('px-1 py-0.5 text-xs bg-muted/50 rounded').children(label)
		return (
			ToolResultModal(h, {
				toolCall,
				toolResult,
				workingDir,
				onClose: () => WiredToolResultModalMessage.RequestedCloseToolResult(),
				onOpenFile: canOpenFile
					? (filePath) => WiredToolResultModalMessage.RequestedOpenToolResultFile({ filePath })
					: undefined,
				footer: [
					h.span
						.key('scroll-hint')
						.class('text-xs text-muted-foreground')
						.children(key('j/k'), ' or ', key('↓/↑'), ' to scroll'),
					h.span
						.key('close-hint')
						.class('text-xs text-muted-foreground')
						.children(key('i'), ' or ', key('ESC'), ' to close'),
				],
			}) ?? h.text('')
		)
	},
})
