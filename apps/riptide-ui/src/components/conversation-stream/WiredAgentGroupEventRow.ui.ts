import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { PermissionUpdate } from '@humanlayer/db/zodschemas/permission-update'
import type { AgentEventGroup, ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import type { SessionDetailContextValue } from '@/components/session-detail/SessionDetailProvider'
import { syncLiveQueryStream, noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { useApprovalStore } from '@/hooks/stores/approvalStore'
import { useExpansionStore } from '@/hooks/stores/expansionStore'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { bigintToNumber } from '@/utils/session-transforms'

import { AgentGroupEventRow } from './AgentGroupEventRow.ui'
import {
	approveEventApproval,
	approveEventApprovalWithSuggestions,
	approvingApprovalIdStream,
	cancelEventApprovalDeny,
	denyFeedbackTextStream,
	denyingApprovalStream,
	startEventApprovalDeny,
	submitEventApprovalDeny,
} from './hooks/useEventRowApprovalHandlers.ui'
import { type EventContext, type EventRead, eventQuery } from './WiredConversationEventRow.ui'

type SessionDetail = SessionDetailContextValue

interface DenyingApproval {
	readonly id: string
	readonly toolName: string
}

export const WiredAgentGroupEventRowProps = Schema.Struct({
	parentAgentEventId: Schema.String,
	sessionId: Schema.String,
	// `useSessionDetail()`, read by the React adapter from the session page's provider.
	sessionDetail: opaque<SessionDetail>(),
})

const WiredAgentGroupEventRowMessage = UiSchema.TaggedEnum({
	ChangedParentRead: { read: opaque<EventRead>() },
	ChangedFocus: { isFocused: Schema.Boolean },
	ChangedExpanded: { isExpanded: Schema.Boolean },
	ChangedApprovingApprovalId: { approvingApprovalId: Schema.NullOr(Schema.String) },
	ChangedDenyingApproval: { denyingApproval: opaque<DenyingApproval | null>() },
	ChangedDenyFeedbackText: { denyFeedbackText: Schema.NullOr(Schema.String) },
	RequestedToggleAgentGroupRow: {},
	ChangedFocusAgentGroupRow: { eventId: Schema.NullOr(Schema.String) },
	RequestedModalAgentGroupRow: { toolCall: opaque<ConversationEvent>() },
	RequestedOpenFileAgentGroupRow: { filePath: Schema.String },
	RequestedApproveAgentGroupRow: { approvalId: Schema.String },
	RequestedApproveWithSuggestionsAgentGroupRow: {
		approvalId: Schema.String,
		applied: opaque<PermissionUpdate[]>(),
	},
	RequestedStartDenyAgentGroupRow: { approvalId: Schema.String },
	RequestedCancelDenyAgentGroupRow: {},
	RequestedSubmitDenyAgentGroupRow: {},
	RequestedCopyAgentGroupRow: { content: Schema.String },
	RequestedOpenArtifactAgentGroupRow: { artifactId: Schema.String },
})

// What the row did through the session page's callbacks and the approval handlers: each is an Effect built in `update`.
const RunAgentGroupEffect = Command.make(
	'app/conversation-stream/RunWiredAgentGroupEffect',
	{ args: { run: opaque<Effect.Effect<void>>() } },
	({ run }) => run.pipe(Effect.as(Component.noop)),
)

const FocusAgentGroupRow = Command.make(
	'app/conversation-stream/FocusWiredAgentGroupRow',
	{ args: { eventId: Schema.NullOr(Schema.String) } },
	({ eventId }) =>
		Effect.sync(() => useFocusStore.getState().setFocusedEventId(eventId, 'mouse')).pipe(Effect.as(Component.noop)),
)

const ToggleAgentExpansion = Command.make(
	'app/conversation-stream/ToggleWiredAgentExpansion',
	{ args: { agentId: Schema.String } },
	({ agentId }) => Effect.sync(() => useExpansionStore.getState().toggle(agentId)).pipe(Effect.as(Component.noop)),
)

// getState() read: subscribing to focusSource would re-render every visible row whenever the input mode flips
// between mouse and keyboard.
const shouldIgnoreMouseEvent = () => useFocusStore.getState().focusSource === 'keyboard'

const contextGroupOf = (sessionDetail: SessionDetail, parentAgentEventId: string): AgentEventGroup | null =>
	[...sessionDetail.conversation.agentGroups.values()].find(
		(candidate) => candidate.parentAgent.id === parentAgentEventId,
	) ?? null

const parentAgentOf = (
	parentRead: EventRead,
	sessionDetail: SessionDetail,
	parentAgentEventId: string,
): ConversationEvent | null => {
	const contextGroup = contextGroupOf(sessionDetail, parentAgentEventId)
	if (!contextGroup) {
		return null
	}
	const parentRow = parentRead.data?.[0]
	if (!parentRow) {
		return contextGroup.parentAgent
	}

	return {
		...contextGroup.parentAgent,
		id: parentRow.id,
		sessionId: parentRow.session_id,
		// SAFETY: the column holds the event type the conversation stream understands.
		eventType: parentRow.event_type as ConversationEvent['eventType'],
		// SAFETY: the column holds the role the conversation stream understands.
		role: parentRow.role as ConversationEvent['role'],
		content: parentRow.content ?? undefined,
		toolId: parentRow.tool_call_id ?? undefined,
		toolName: parentRow.tool_name ?? undefined,
		toolInputJson: parentRow.tool_input_json
			? typeof parentRow.tool_input_json === 'string'
				? parentRow.tool_input_json
				: JSON.stringify(parentRow.tool_input_json)
			: undefined,
		parentToolUseId: parentRow.parent_tool_use_id ?? undefined,
		toolResultForId: parentRow.tool_result_for_id ?? undefined,
		toolResultContent: parentRow.tool_result_content ?? undefined,
		createdAt: new Date(bigintToNumber(parentRow.created_at) ?? Date.now()),
	}
}

const groupOf = (
	parentRead: EventRead,
	sessionDetail: SessionDetail,
	parentAgentEventId: string,
): AgentEventGroup | null => {
	const contextGroup = contextGroupOf(sessionDetail, parentAgentEventId)
	const parentAgent = parentAgentOf(parentRead, sessionDetail, parentAgentEventId)
	if (!contextGroup || !parentAgent) {
		return null
	}
	return { ...contextGroup, parentAgent }
}

/**
 * Wired agent-group row. The virtualized parent passes only stable identifiers; this leaf queries its parent event and
 * reads the remaining session/group data from the session detail it is given.
 *
 * Draw it as `WiredAgentGroupEventRow(h, { key, props: { parentAgentEventId, sessionId, sessionDetail } })`.
 */
export const WiredAgentGroupEventRow = Html.component({
	name: 'WiredAgentGroupEventRow',
	props: WiredAgentGroupEventRowProps,
	model: Schema.Struct({
		parentRead: opaque<EventRead>(),
		isFocused: Schema.Boolean,
		isExpanded: Schema.Boolean,
		approvingApprovalId: Schema.NullOr(Schema.String),
		denyingApproval: opaque<DenyingApproval | null>(),
		denyFeedbackText: Schema.NullOr(Schema.String),
	}),
	message: WiredAgentGroupEventRowMessage,
}).make({
	init: ($) => {
		const agentId = contextGroupOf($.props.sessionDetail, $.props.parentAgentEventId)?.parentAgent.toolId
		return {
			parentRead: noLiveQueryRead<EventContext>(),
			isFocused: useFocusStore.getState().focusedEventId === $.props.parentAgentEventId,
			isExpanded: agentId ? useExpansionStore.getState().expandedAgents.has(agentId) : false,
			approvingApprovalId: useApprovalStore.getState().approvingApprovalId,
			denyingApproval: useApprovalStore.getState().denyingApproval,
			denyFeedbackText: useApprovalStore.getState().denyFeedbackText,
		}
	},
	update: {
		ChangedParentRead: ($, { read }) => $.evolve({ parentRead: read }),
		ChangedFocus: ($, { isFocused }) => $.evolve({ isFocused }),
		ChangedExpanded: ($, { isExpanded }) => $.evolve({ isExpanded }),
		ChangedApprovingApprovalId: ($, { approvingApprovalId }) => $.evolve({ approvingApprovalId }),
		ChangedDenyingApproval: ($, { denyingApproval }) => $.evolve({ denyingApproval }),
		ChangedDenyFeedbackText: ($, { denyFeedbackText }) => $.evolve({ denyFeedbackText }),
		RequestedToggleAgentGroupRow: ($) => {
			const { sessionDetail, parentAgentEventId } = $.props
			const agentId = parentAgentOf($.model.parentRead, sessionDetail, parentAgentEventId)?.toolId
			const group = groupOf($.model.parentRead, sessionDetail, parentAgentEventId)
			if (!agentId || group?.hasPendingApproval) {
				return $.model
			}
			return $.run(ToggleAgentExpansion.make({ agentId }))
		},
		ChangedFocusAgentGroupRow: ($, { eventId }) => $.run(FocusAgentGroupRow.make({ eventId })),
		RequestedModalAgentGroupRow: ($, { toolCall }) =>
			$.run(
				RunAgentGroupEffect.make({
					run: Effect.sync(() => $.props.sessionDetail.handleRequestModal(toolCall)),
				}),
			),
		RequestedOpenFileAgentGroupRow: ($, { filePath }) =>
			$.run(RunAgentGroupEffect.make({ run: Effect.sync(() => $.props.sessionDetail.handleOpenFile(filePath)) })),
		RequestedApproveAgentGroupRow: ($, { approvalId }) =>
			$.run(RunAgentGroupEffect.make({ run: approveEventApproval(approvalId) })),
		RequestedApproveWithSuggestionsAgentGroupRow: ($, { approvalId, applied }) =>
			$.run(RunAgentGroupEffect.make({ run: approveEventApprovalWithSuggestions(approvalId, applied) })),
		RequestedStartDenyAgentGroupRow: ($, { approvalId }) => {
			const { sessionDetail, parentAgentEventId } = $.props
			const parentAgent = parentAgentOf($.model.parentRead, sessionDetail, parentAgentEventId)
			const group = groupOf($.model.parentRead, sessionDetail, parentAgentEventId)
			const subAgentEvents = group?.subAgentEvents ?? []
			const event = [parentAgent, ...subAgentEvents].find((candidate) => candidate?.approvalId === approvalId)
			return $.run(
				RunAgentGroupEffect.make({ run: startEventApprovalDeny({ approvalId, toolName: event?.toolName }) }),
			)
		},
		RequestedCancelDenyAgentGroupRow: ($) => $.run(RunAgentGroupEffect.make({ run: cancelEventApprovalDeny() })),
		RequestedSubmitDenyAgentGroupRow: ($) => $.run(RunAgentGroupEffect.make({ run: submitEventApprovalDeny() })),
		RequestedCopyAgentGroupRow: ($, { content }) =>
			$.run(RunAgentGroupEffect.make({ run: Effect.sync(() => $.props.sessionDetail.handleCopy(content)) })),
		RequestedOpenArtifactAgentGroupRow: ($, { artifactId }) =>
			$.run(
				RunAgentGroupEffect.make({
					run: Effect.sync(() => $.props.sessionDetail.artifactPanel.handleArtifactClick(artifactId)),
				}),
			),
	},
	subscriptions: ({ model, props }) => {
		const { parentAgentEventId, sessionId, sessionDetail } = props
		const agentId = parentAgentOf(model.parentRead, sessionDetail, parentAgentEventId)?.toolId ?? null
		return [
			Subscription.make('parent', [parentAgentEventId, sessionId], ([eventId, sessionId]) =>
				syncLiveQueryStream((q, sync) => eventQuery(q, sync, eventId, sessionId)).pipe(
					Stream.map((read) => WiredAgentGroupEventRowMessage.ChangedParentRead({ read })),
				),
			),
			Subscription.make('focus', [parentAgentEventId], ([eventId]) =>
				zustandStream(useFocusStore, (state) => state.focusedEventId === eventId).pipe(
					Stream.map((isFocused) => WiredAgentGroupEventRowMessage.ChangedFocus({ isFocused })),
				),
			),
			Subscription.make('expanded', [agentId], ([expandedAgentId]) =>
				zustandStream(useExpansionStore, (state) =>
					expandedAgentId ? state.expandedAgents.has(expandedAgentId) : false,
				).pipe(Stream.map((isExpanded) => WiredAgentGroupEventRowMessage.ChangedExpanded({ isExpanded }))),
			),
			Subscription.make(
				'approving',
				approvingApprovalIdStream().pipe(
					Stream.map((approvingApprovalId) =>
						WiredAgentGroupEventRowMessage.ChangedApprovingApprovalId({ approvingApprovalId }),
					),
				),
			),
			Subscription.make(
				'denying',
				denyingApprovalStream().pipe(
					Stream.map((denyingApproval) =>
						WiredAgentGroupEventRowMessage.ChangedDenyingApproval({ denyingApproval }),
					),
				),
			),
			Subscription.make(
				'deny-feedback',
				denyFeedbackTextStream().pipe(
					Stream.map((denyFeedbackText) =>
						WiredAgentGroupEventRowMessage.ChangedDenyFeedbackText({ denyFeedbackText }),
					),
				),
			),
		]
	},
	view: (h, model) => {
		const { sessionDetail, parentAgentEventId } = h.props
		const group = groupOf(model.parentRead, sessionDetail, parentAgentEventId)
		if (!group) {
			return h.text('')
		}
		const { session, conversation } = sessionDetail
		const isInterrupted = session.status === 'interrupted' || session.status === 'interrupt_requested'
		const isSessionActive = session.status === 'running' || session.status === 'launching'

		return AgentGroupEventRow(h, {
			props: {
				group,
				toolResultsByKey: conversation.toolResultsByKey,
				workingDir: session.working_directory ?? undefined,
				isInterrupted,
				isSessionActive,
				isCurrentTurn: conversation.currentTurnEventIds.has(parentAgentEventId),
				renderChildren: false,
				isFocused: model.isFocused,
				// Only read by the renderChildren=true path (sub-rows render inline);
				// this row virtualizes children separately, so don't subscribe for it.
				focusedEventId: null,
				isExpanded: model.isExpanded,
				sessionTaskId: session.task_id,
				shouldIgnoreMouseEvent,
				canRequestModal: true,
				canOpenFile: true,
				canApprove: true,
				canApproveWithSuggestions: true,
				canCancelDeny: true,
				canSubmitDeny: true,
				approvingApprovalId: model.approvingApprovalId,
				denyingApprovalId: model.denyingApproval?.id ?? null,
				hasDenyFeedback: !!model.denyFeedbackText?.trim(),
				canCopy: true,
				canFork: false,
				canProceedToNextStep: false,
				canViewArtifact: false,
				canShareArtifact: false,
				canClickPinnedUserMessage: false,
				isApprovalActionsHidden: !sessionDetail.canResolveApproval,
			},
			onEmit: {
				RequestedToggle: () => WiredAgentGroupEventRowMessage.RequestedToggleAgentGroupRow(),
				ChangedFocus: ({ eventId }) => WiredAgentGroupEventRowMessage.ChangedFocusAgentGroupRow({ eventId }),
				RequestedModal: ({ toolCall }) =>
					WiredAgentGroupEventRowMessage.RequestedModalAgentGroupRow({ toolCall }),
				RequestedOpenFile: ({ filePath }) =>
					WiredAgentGroupEventRowMessage.RequestedOpenFileAgentGroupRow({ filePath }),
				RequestedApprove: ({ approvalId }) =>
					WiredAgentGroupEventRowMessage.RequestedApproveAgentGroupRow({ approvalId }),
				RequestedApproveWithSuggestions: ({ approvalId, applied }) =>
					WiredAgentGroupEventRowMessage.RequestedApproveWithSuggestionsAgentGroupRow({
						approvalId,
						applied,
					}),
				RequestedStartDeny: ({ approvalId }) =>
					WiredAgentGroupEventRowMessage.RequestedStartDenyAgentGroupRow({ approvalId }),
				RequestedCancelDeny: () => WiredAgentGroupEventRowMessage.RequestedCancelDenyAgentGroupRow(),
				RequestedSubmitDeny: () => WiredAgentGroupEventRowMessage.RequestedSubmitDenyAgentGroupRow(),
				RequestedCopy: ({ content }) => WiredAgentGroupEventRowMessage.RequestedCopyAgentGroupRow({ content }),
				// Not given in the wired row (`onForkFromMessage`, `onProceedToNextStep`, `onViewArtifact`, `onShareArtifact`,
				// `onPinnedUserMessageClick`), so the row never offers them.
				RequestedFork: () => undefined,
				RequestedNextStep: () => undefined,
				RequestedViewArtifact: () => undefined,
				RequestedShareArtifact: () => undefined,
				ClickedPinnedUserMessage: () => undefined,
				RequestedOpenArtifact: ({ artifactId }) =>
					WiredAgentGroupEventRowMessage.RequestedOpenArtifactAgentGroupRow({ artifactId }),
			},
		})
	},
})
