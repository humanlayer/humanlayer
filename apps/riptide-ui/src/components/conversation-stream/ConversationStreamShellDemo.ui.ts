import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	type AgentEventGroup,
	type ConversationEvent,
	createToolResultsByKey,
} from '@humanlayer/ui/components/conversation-stream'
import { ConversationStream } from '@humanlayer/ui/components/conversation-stream/conversation-stream.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { openFileInEditor } from '@/lib/file-opener'
import { logger } from '@/lib/logger'

import {
	conversationNavigationHotkeyStream,
	makeConversationNavigationController,
	makeConversationNavigationState,
	runConversationNavigationAction,
} from './hooks/useConversationNavigation.ui'

const DEFAULT_WORKING_DIR = '/Users/dev/project'

export const ConversationStreamShellDemoProps = Schema.Struct({
	events: opaque<ConversationEvent[]>(),
	agentGroups: Schema.optional(opaque<Map<string, AgentEventGroup>>()),
	workingDir: Schema.optional(Schema.String),
})

const NavigationAction = Schema.Literals([
	'focusNext',
	'focusPrevious',
	'collapse',
	'expand',
	'inspect',
	'jumpToUser',
	'openFile',
	'jumpToBottom',
	'jumpToTop',
])

const ConversationStreamShellDemoMessage = UiSchema.TaggedEnum({
	ChangedFocusedEvent: { focusedEventId: Schema.NullOr(Schema.String) },
	EnteredStreamPointer: { eventId: Schema.String },
	LeftStreamPointer: {},
	ToggledAgentGroup: { agentId: Schema.String },
	RequestedModal: { event: opaque<ConversationEvent>() },
	RequestedOpenFile: { filePath: Schema.String },
	RequestedApprove: { approvalId: Schema.String },
	RequestedStartDeny: { approvalId: Schema.String },
	RequestedStreamCancelDeny: {},
	PressedNavigationKey: { action: NavigationAction },
	PressedApproveKey: {},
	PressedDenyKey: {},
	PressedEscape: {},
	ClickedModalBackdrop: {},
	ClickedModalClose: {},
	CompletedApproval: {},
})

const FocusStreamRow = Command.make(
	'app/conversation-stream/FocusDemoRow',
	{ args: { eventId: Schema.NullOr(Schema.String) } },
	({ eventId }) =>
		Effect.sync(() => {
			if (eventId === null) {
				useFocusStore.getState().clearFocus()
			} else {
				useFocusStore.getState().setFocusedEventId(eventId, 'mouse')
			}
		}).pipe(Effect.as(Component.noop)),
)

const LogDemo = Command.make(
	'app/conversation-stream/LogDemo',
	{ args: { message: Schema.String, detail: Schema.optional(Schema.String) } },
	({ message, detail }) =>
		Effect.sync(() => {
			logger.info(message, detail)
		}).pipe(Effect.as(Component.noop)),
)

// Simulate an API call.
const ApproveInDemo = Command.make(
	'app/conversation-stream/ApproveInDemo',
	{ args: { approvalId: Schema.String } },
	({ approvalId }) =>
		Effect.sync(() => {
			logger.info('[Demo] Approve:', approvalId)
		}).pipe(
			Effect.andThen(Effect.sleep(1000)),
			Effect.andThen(
				Effect.sync(() => {
					logger.info('[Demo] Approved!')
					return ConversationStreamShellDemoMessage.CompletedApproval()
				}),
			),
		),
)

const OpenDemoFile = Command.make(
	'app/conversation-stream/OpenDemoFile',
	{ args: { filePath: Schema.String, workingDir: Schema.String } },
	({ filePath, workingDir }) =>
		Effect.tryPromise(() => openFileInEditor({ filePath, workingDir })).pipe(
			Effect.ignore,
			Effect.as(Component.noop),
		),
)

const RunNavigation = Command.make(
	'app/conversation-stream/RunDemoNavigation',
	{
		args: {
			action: NavigationAction,
			events: opaque<ConversationEvent[]>(),
			agentGroups: opaque<Map<string, AgentEventGroup>>(),
			expandedAgents: opaque<Set<string>>(),
		},
	},
	({ action, events, agentGroups, expandedAgents }) => {
		// The hook's callbacks (`onToggleAgentGroup`, `onRequestModal`, `onOpenFile`) become the demo's own requests, the
		// same messages the stream sends. A key press makes at most one of them.
		const outcomes: (typeof ConversationStreamShellDemoMessage.Type)[] = []
		const controller = makeConversationNavigationController(
			{
				events,
				rootEvents: events,
				agentGroups,
				getExpandedAgents: () => expandedAgents,
				onToggleAgentGroup: (agentId) => {
					outcomes.push(ConversationStreamShellDemoMessage.ToggledAgentGroup({ agentId }))
				},
				onRequestModal: (event) => {
					outcomes.push(ConversationStreamShellDemoMessage.RequestedModal({ event }))
				},
				onOpenFile: (filePath) => {
					outcomes.push(ConversationStreamShellDemoMessage.RequestedOpenFile({ filePath }))
				},
				toolResultsByKey: createToolResultsByKey(events),
			},
			makeConversationNavigationState(events),
		)
		return runConversationNavigationAction(controller, action).pipe(
			Effect.map(() => {
				return outcomes[0] ?? Component.noop
			}),
		)
	},
)

const pendingApprovalOf = (events: readonly ConversationEvent[], focusedEventId: string | null) => {
	if (!focusedEventId) {
		return undefined
	}
	const event = events.find((candidate) => candidate.id === focusedEventId)
	return event?.approvalStatus === 'pending' && event.approvalId ? event.approvalId : undefined
}

const initialExpandedAgents = (agentGroups: ReadonlyMap<string, AgentEventGroup>): Set<string> => {
	// Auto-expand agents with pending approvals
	const expanded = new Set<string>()
	for (const [agentId, group] of agentGroups) {
		if (group.hasPendingApproval) {
			expanded.add(agentId)
		}
	}
	return expanded
}

const NO_AGENT_GROUPS = new Map<string, AgentEventGroup>()

// `<span className><kbd>j</kbd>/<kbd>k</kbd> navigate</span>`.
const hint = <Msg>(h: Html.H<Msg>, keys: readonly string[], label: string, className?: string) =>
	(className === undefined ? h.span : h.span.class(className)).children(
		...keys.flatMap((key, index) => [index === 0 ? null : '/', h.kbd.children(key)]),
		label,
	)

/**
 * Demo wrapper for Storybook with mock interactions: approvals, a tool-input modal and the stream's keyboard
 * navigation, over a stream with no virtualizer.
 *
 * Draw it as `ConversationStreamShellDemo(h, { props: { events, agentGroups?, workingDir? } })`.
 */
export const ConversationStreamShellDemo = Html.component({
	name: 'ConversationStreamShellDemo',
	props: ConversationStreamShellDemoProps,
	model: Schema.Struct({
		focusedEventId: Schema.NullOr(Schema.String),
		// Task expansion state
		expandedAgents: opaque<Set<string>>(),
		// Approval state
		approvingApprovalId: Schema.NullOr(Schema.String),
		denyingApprovalId: Schema.NullOr(Schema.String),
		// Modal state
		modalEvent: Schema.NullOr(opaque<ConversationEvent>()),
	}),
	message: ConversationStreamShellDemoMessage,
}).make({
	init: ($) => ({
		focusedEventId: useFocusStore.getState().focusedEventId,
		expandedAgents: initialExpandedAgents($.props.agentGroups ?? NO_AGENT_GROUPS),
		approvingApprovalId: null,
		denyingApprovalId: null,
		modalEvent: null,
	}),
	update: {
		ChangedFocusedEvent: ($, { focusedEventId }) => $.evolve({ focusedEventId }),
		EnteredStreamPointer: ($, { eventId }) => $.run(FocusStreamRow.make({ eventId })),
		LeftStreamPointer: ($) => $.run(FocusStreamRow.make({ eventId: null })),
		ToggledAgentGroup: ($, { agentId }) =>
			$.evolve({
				expandedAgents: (previous) => {
					const next = new Set(previous)
					if (next.has(agentId)) {
						next.delete(agentId)
					} else {
						next.add(agentId)
					}
					return next
				},
			}),
		RequestedModal: ($, { event }) =>
			$.evolve({ modalEvent: event }).run(
				LogDemo.make({ message: '[Demo] Request modal:', detail: event.toolName }),
			),
		RequestedOpenFile: ($, { filePath }) =>
			$.run(OpenDemoFile.make({ filePath, workingDir: $.props.workingDir ?? DEFAULT_WORKING_DIR })),
		RequestedApprove: ($, { approvalId }) =>
			$.evolve({ approvingApprovalId: approvalId }).run(ApproveInDemo.make({ approvalId })),
		RequestedStartDeny: ($, { approvalId }) =>
			// In real app, this would focus the response editor
			$.evolve({ denyingApprovalId: approvalId }).run(
				LogDemo.make({ message: '[Demo] Start deny:', detail: approvalId }),
			),
		RequestedStreamCancelDeny: ($) => $.evolve({ denyingApprovalId: null }),
		PressedNavigationKey: ($, { action }) =>
			$.run(
				RunNavigation.make({
					action,
					events: $.props.events,
					agentGroups: $.props.agentGroups ?? NO_AGENT_GROUPS,
					expandedAgents: $.model.expandedAgents,
				}),
			),
		PressedApproveKey: ($) => {
			const approvalId = pendingApprovalOf($.props.events, $.model.focusedEventId)
			return approvalId === undefined
				? $.model
				: $.evolve({ approvingApprovalId: approvalId }).run(ApproveInDemo.make({ approvalId }))
		},
		PressedDenyKey: ($) => {
			const approvalId = pendingApprovalOf($.props.events, $.model.focusedEventId)
			return approvalId === undefined
				? $.model
				: $.evolve({ denyingApprovalId: approvalId }).run(
						LogDemo.make({ message: '[Demo] Start deny:', detail: approvalId }),
					)
		},
		// Escape to close modal
		PressedEscape: ($) => {
			if ($.model.modalEvent !== null) {
				return $.evolve({ modalEvent: null })
			}
			if ($.model.denyingApprovalId !== null) {
				return $.evolve({ denyingApprovalId: null })
			}
			return $.model
		},
		ClickedModalBackdrop: ($) => $.evolve({ modalEvent: null }),
		ClickedModalClose: ($) => $.evolve({ modalEvent: null }),
		CompletedApproval: ($) => $.evolve({ approvingApprovalId: null }),
	},
	subscriptions: () => [
		Subscription.make(
			'focused-event',
			zustandStream(useFocusStore, (state) => state.focusedEventId).pipe(
				Stream.map((focusedEventId) =>
					ConversationStreamShellDemoMessage.ChangedFocusedEvent({ focusedEventId }),
				),
			),
		),
		// The navigation hook's bindings. The demo has no virtualizer, so the scroll subscription would do nothing.
		Subscription.make(
			'conversation-keys',
			conversationNavigationHotkeyStream({ scopes: [HOTKEY_SCOPES.SESSION_DETAIL] }).pipe(
				Stream.map((action) => ConversationStreamShellDemoMessage.PressedNavigationKey({ action })),
			),
		),
		// Approval hotkeys
		Subscription.make(
			'approve-key',
			hotkeyStream('a').pipe(Stream.map(() => ConversationStreamShellDemoMessage.PressedApproveKey())),
		),
		Subscription.make(
			'deny-key',
			hotkeyStream('d').pipe(Stream.map(() => ConversationStreamShellDemoMessage.PressedDenyKey())),
		),
		Subscription.make(
			'escape-key',
			hotkeyStream('Escape').pipe(Stream.map(() => ConversationStreamShellDemoMessage.PressedEscape())),
		),
	],
	view: (h, model) => {
		const { events, agentGroups = NO_AGENT_GROUPS, workingDir = DEFAULT_WORKING_DIR } = h.props
		const { modalEvent } = model

		return h.div.class('h-full flex flex-col').children(
			// Keyboard hint bar
			h.div
				.class('flex-shrink-0 p-2 bg-muted/20 border-b text-sm text-muted-foreground')
				.children(
					hint(h, ['j', 'k'], ' navigate', 'mr-4'),
					hint(h, ['h', 'l'], ' collapse/expand', 'mr-4'),
					hint(h, ['i'], ' inspect', 'mr-4'),
					hint(h, ['u'], ' user message', 'mr-4'),
					hint(h, ['o'], ' open file', 'mr-4'),
					hint(h, ['a'], ' approve', 'mr-4'),
					hint(h, ['d'], ' deny'),
				),

			// Stream
			h.div.class('flex-1 min-h-0').children(
				ConversationStream(h, {
					props: {
						events,
						agentGroups,
						toolResultsByKey: createToolResultsByKey(events),
						workingDir,
						focusedEventId: model.focusedEventId,
						expandedAgents: model.expandedAgents,
						canRequestModal: true,
						canOpenFile: true,
						canApprove: true,
						canCancelDeny: true,
						canSubmitDeny: false,
						canCopy: false,
						approvingApprovalId: model.approvingApprovalId,
						denyingApprovalId: model.denyingApprovalId,
						className: 'h-full',
					},
					onEmit: {
						EnteredPointer: ({ eventId }) =>
							ConversationStreamShellDemoMessage.EnteredStreamPointer({ eventId }),
						LeftPointer: () => ConversationStreamShellDemoMessage.LeftStreamPointer(),
						RequestedToggleAgentGroup: ({ agentId }) =>
							ConversationStreamShellDemoMessage.ToggledAgentGroup({ agentId }),
						RequestedModal: ({ toolCall }) =>
							ConversationStreamShellDemoMessage.RequestedModal({ event: toolCall }),
						RequestedOpenFile: ({ filePath }) =>
							ConversationStreamShellDemoMessage.RequestedOpenFile({ filePath }),
						RequestedApprove: ({ approvalId }) =>
							ConversationStreamShellDemoMessage.RequestedApprove({ approvalId }),
						RequestedStartDeny: ({ approvalId }) =>
							ConversationStreamShellDemoMessage.RequestedStartDeny({ approvalId }),
						RequestedCancelDeny: () => ConversationStreamShellDemoMessage.RequestedStreamCancelDeny(),
						RequestedSubmitDeny: () => undefined,
						RequestedCopy: () => undefined,
					},
				}),
			),

			// Simple modal placeholder
			modalEvent === null
				? null
				: h.div
						.class('fixed inset-0 bg-black/50 flex items-center justify-center')
						.on('click', ConversationStreamShellDemoMessage.ClickedModalBackdrop())
						.children(
							// Handlers go to the innermost element only, so this one keeps clicks inside the modal off the backdrop.
							h.div
								.class('bg-background border rounded-lg p-4 max-w-2xl max-h-[80vh] overflow-auto')
								.on('click', () => undefined)
								.children(
									h.h2.class('font-semibold mb-2').children(modalEvent.toolName ?? null),
									h.pre
										.class('text-sm bg-muted/20 p-2 rounded')
										.children(
											JSON.stringify(JSON.parse(modalEvent.toolInputJson || '{}'), null, 2),
										),
									h.button
										.attr('type', 'button')
										.class('mt-4 px-3 py-1 bg-primary text-primary-foreground rounded')
										.on('click', ConversationStreamShellDemoMessage.ClickedModalClose())
										.children('Close (Esc)'),
								),
						),
		)
	},
})
