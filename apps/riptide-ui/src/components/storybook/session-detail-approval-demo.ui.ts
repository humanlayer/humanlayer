import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	type AgentEventGroup,
	type ConversationEvent,
	createToolResultsByKey,
} from '@humanlayer/ui/components/conversation-stream'
import { ConversationStream } from '@humanlayer/ui/components/conversation-stream/conversation-stream.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema } from 'effect'

import { ContinueSessionInputPure } from '@/components/ContinueSessionInput.ui'
import { logger } from '@/lib/logger'

const DEFAULT_WORKING_DIR = '/Users/dev/project'
const DEFAULT_SESSION_STATUS = 'needs_approval'

export const SessionDetailApprovalDemoProps = Schema.Struct({
	events: opaque<ConversationEvent[]>(),
	agentGroups: Schema.optional(opaque<Map<string, AgentEventGroup>>()),
	workingDir: Schema.optional(Schema.String),
	sessionStatus: Schema.optional(Schema.String),
})

const SessionDetailApprovalDemoMessage = UiSchema.TaggedEnum({
	RequestedToggleAgentGroup: { agentId: Schema.String },
	RequestedApprove: { approvalId: Schema.String },
	CompletedSimulateApprove: { approvalId: Schema.String },
	RequestedStartDeny: { approvalId: Schema.String },
	RequestedCancelDeny: {},
	RequestedSubmitInlineDeny: {},
	RequestedSubmitDeny: { message: Schema.String },
	CompletedSimulateDeny: { approvalId: Schema.String },
	ChangedDenyFeedbackText: { text: Schema.NullOr(Schema.String) },
	RequestedSubmitComposer: { params: opaque<object>() },
	RequestedInterruptComposer: { message: Schema.optional(Schema.String) },
})

// The two demo "API calls": a log, a wait, and the state they settled.
const SimulateApprove = Command.make(
	'app/storybook/SimulateApprove',
	{ args: { approvalId: Schema.String } },
	({ approvalId }) =>
		Effect.sync(() => logger.info('[Demo] Approving:', approvalId)).pipe(
			Effect.andThen(Effect.sleep('1 second')),
			Effect.andThen(Effect.sync(() => logger.info('[Demo] Approved!'))),
			Effect.as(SessionDetailApprovalDemoMessage.CompletedSimulateApprove({ approvalId })),
		),
)

const SimulateDeny = Command.make(
	'app/storybook/SimulateDeny',
	{ args: { approvalId: Schema.String, message: Schema.String } },
	({ approvalId, message }) =>
		Effect.sync(() => logger.info('[Demo] Denying:', approvalId, 'with message:', message)).pipe(
			Effect.andThen(Effect.sleep('500 millis')),
			Effect.andThen(Effect.sync(() => logger.info('[Demo] Denied!'))),
			Effect.as(SessionDetailApprovalDemoMessage.CompletedSimulateDeny({ approvalId })),
		),
)

const LogSubmit = Command.make('app/storybook/LogSubmit', { args: { params: opaque<object>() } }, ({ params }) =>
	Effect.sync(() => logger.info('[Demo] Submit:', params)).pipe(Effect.as(Component.noop)),
)

const LogInterrupt = Command.make(
	'app/storybook/LogInterrupt',
	{ args: { message: Schema.optional(Schema.String) } },
	({ message }) => Effect.sync(() => logger.info('[Demo] Interrupt:', message)).pipe(Effect.as(Component.noop)),
)

const withApprovalStatus = (
	events: ConversationEvent[],
	approvalId: string,
	approvalStatus: 'approved' | 'denied',
): ConversationEvent[] =>
	events.map((event) => (event.approvalId === approvalId ? { ...event, approvalStatus } : event))

/**
 * The session detail approval flow, with the approve and deny calls simulated: a conversation stream with inline approve and
 * deny buttons above the composer, which switches to denial mode.
 *   SessionDetailApprovalDemo(h, { props: { events, agentGroups, workingDir, sessionStatus } })
 */
export const SessionDetailApprovalDemo = Html.component({
	name: 'SessionDetailApprovalDemo',
	props: SessionDetailApprovalDemoProps,
	model: Schema.Struct({
		events: opaque<ConversationEvent[]>(),
		expandedAgents: opaque<Set<string>>(),
		approvingApprovalId: Schema.NullOr(Schema.String),
		denyingApproval: Schema.NullOr(opaque<{ id: string; toolName: string }>()),
		denyFeedbackText: Schema.NullOr(Schema.String),
		// `denyRef.submitDeny()`: each click is a new id, which the composer answers by submitting.
		denyRequestId: Schema.Number,
	}),
	message: SessionDetailApprovalDemoMessage,
}).make({
	init: ({ props }) => {
		const expandedAgents = new Set<string>()
		for (const [agentId, group] of props.agentGroups ?? new Map<string, AgentEventGroup>()) {
			if (group.hasPendingApproval) {
				expandedAgents.add(agentId)
			}
		}
		return {
			events: props.events,
			expandedAgents,
			approvingApprovalId: null,
			denyingApproval: null,
			denyFeedbackText: null,
			denyRequestId: 0,
		}
	},
	update: {
		RequestedToggleAgentGroup: ($, { agentId }) => {
			const next = new Set($.model.expandedAgents)
			if (next.has(agentId)) {
				next.delete(agentId)
			} else {
				next.add(agentId)
			}
			return $.evolve({ expandedAgents: next })
		},
		RequestedApprove: ($, { approvalId }) =>
			$.evolve({ approvingApprovalId: approvalId }).run(SimulateApprove.make({ approvalId })),
		CompletedSimulateApprove: ($, { approvalId }) =>
			$.evolve({
				events: withApprovalStatus($.model.events, approvalId, 'approved'),
				approvingApprovalId: null,
			}),
		RequestedStartDeny: ($, { approvalId }) => {
			const event = $.model.events.find((candidate) => candidate.approvalId === approvalId)
			return event
				? $.evolve({ denyingApproval: { id: approvalId, toolName: event.toolName || 'Unknown' } })
				: $.model
		},
		RequestedCancelDeny: ($) => $.evolve({ denyingApproval: null, denyFeedbackText: null }),
		RequestedSubmitInlineDeny: ($) => $.evolve({ denyRequestId: (id) => id + 1 }),
		RequestedSubmitDeny: ($, { message }) =>
			$.model.denyingApproval
				? $.evolve({}).run(SimulateDeny.make({ approvalId: $.model.denyingApproval.id, message }))
				: $.model,
		CompletedSimulateDeny: ($, { approvalId }) =>
			$.evolve({ events: withApprovalStatus($.model.events, approvalId, 'denied'), denyingApproval: null }),
		ChangedDenyFeedbackText: ($, { text }) => $.evolve({ denyFeedbackText: text }),
		RequestedSubmitComposer: ($, { params }) => $.evolve({}).run(LogSubmit.make({ params })),
		RequestedInterruptComposer: ($, { message }) => $.evolve({}).run(LogInterrupt.make({ message })),
	},
	view: (h, model) => {
		const { agentGroups, workingDir = DEFAULT_WORKING_DIR, sessionStatus = DEFAULT_SESSION_STATUS } = h.props
		const pendingApproval = model.events.find((event) => event.approvalStatus === 'pending')
		return h.div.class('h-full flex flex-col').children(
			h.div.class('flex-1 min-h-0 overflow-auto').children(
				ConversationStream(h, {
					props: {
						events: model.events,
						agentGroups: agentGroups ?? new Map(),
						toolResultsByKey: createToolResultsByKey(model.events),
						workingDir,
						expandedAgents: model.expandedAgents,
						canApprove: true,
						canCancelDeny: true,
						canSubmitDeny: true,
						approvingApprovalId: model.approvingApprovalId,
						denyingApprovalId: model.denyingApproval?.id ?? null,
						hasDenyFeedback: !!model.denyFeedbackText?.trim(),
					},
					onEmit: {
						EnteredPointer: () => undefined,
						LeftPointer: () => undefined,
						RequestedToggleAgentGroup: ({ agentId }) =>
							SessionDetailApprovalDemoMessage.RequestedToggleAgentGroup({ agentId }),
						RequestedModal: () => undefined,
						RequestedOpenFile: () => undefined,
						RequestedApprove: ({ approvalId }) =>
							SessionDetailApprovalDemoMessage.RequestedApprove({ approvalId }),
						RequestedStartDeny: ({ approvalId }) =>
							SessionDetailApprovalDemoMessage.RequestedStartDeny({ approvalId }),
						RequestedCancelDeny: () => SessionDetailApprovalDemoMessage.RequestedCancelDeny(),
						RequestedSubmitDeny: () => SessionDetailApprovalDemoMessage.RequestedSubmitInlineDeny(),
						RequestedCopy: () => undefined,
					},
				}),
			),
			h.div.class('flex-shrink-0 border-t p-4').children(
				ContinueSessionInputPure(h, {
					props: {
						sessionId: '00000000-0000-0000-0000-000000000000',
						canPrompt: true,
						canManageSession: true,
						sessionStatus,
						canInterrupt: true,
						permissionsMode: 'default',
						contextWindowTokens: 65000,
						contextWindowLimit: 968000,
						model: 'claude-sonnet-5',
						// Denial mode props
						isDenying: !!model.denyingApproval,
						denyCommand: model.denyRequestId === 0 ? undefined : { id: model.denyRequestId },
					},
					onEmit: {
						RequestedSubmit: (params) =>
							SessionDetailApprovalDemoMessage.RequestedSubmitComposer({ params }),
						RequestedInterrupt: ({ message }) =>
							SessionDetailApprovalDemoMessage.RequestedInterruptComposer({ message }),
						RequestedQueue: () => undefined,
						ChangedForkContent: () => undefined,
						Focused: () => undefined,
						Blurred: () => undefined,
						RequestedToggleBypass: () => undefined,
						PickedPermissionMode: () => undefined,
						RequestedToggleAutoAdvance: () => undefined,
						RequestedToggleArchive: () => undefined,
						RequestedFork: () => undefined,
						RequestedChangeModelSelectorOpen: () => undefined,
						RequestedLaunchDaemon: () => undefined,
						RequestedCancelDeny: () => SessionDetailApprovalDemoMessage.RequestedCancelDeny(),
						RequestedSubmitDeny: ({ message }) =>
							SessionDetailApprovalDemoMessage.RequestedSubmitDeny({ message }),
						ChangedDenyContentText: ({ text }) =>
							SessionDetailApprovalDemoMessage.ChangedDenyFeedbackText({ text }),
						RequestedIterateInNewSession: () => undefined,
						ChangedArchiveOnFork: () => undefined,
						RequestedForkConfirm: () => undefined,
						RequestedForkCancel: () => undefined,
						RequestedUploadFiles: () => undefined,
						RequestedUpdateModel: () => undefined,
						RequestedUpdateEffort: () => undefined,
						RequestedUpdateFastMode: () => undefined,
						RequestedHandoff: () => undefined,
					},
					slots: { multiplayerPromptingControl: [] },
				}),
			),
			pendingApproval && !model.denyingApproval
				? h.div
						.class('flex-shrink-0 px-4 pb-2 text-xs text-muted-foreground')
						.children(
							'Press ',
							h.kbd.class('px-1 py-0.5 bg-muted rounded').children('A'),
							' to approve or ',
							h.kbd.class('px-1 py-0.5 bg-muted rounded').children('D'),
							' to deny the pending approval',
						)
				: null,
		)
	},
})
