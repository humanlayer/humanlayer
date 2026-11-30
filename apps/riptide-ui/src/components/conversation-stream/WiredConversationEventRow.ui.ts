import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { NextStepSuggestion } from '@humanlayer/db/zodschemas/next-step'
import type { PermissionUpdate } from '@humanlayer/db/zodschemas/permission-update'
import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { parseContextCompaction } from '@humanlayer/ui/components/conversation-stream'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { and, eq, type InitialQueryBuilder, type QueryBuilder } from '@tanstack/db'
import { Effect, Schema, Stream } from 'effect'
import type * as AsyncResult from 'effect/reactivity/AsyncResult'

import { isGitPushToolCall } from '@/components/github/push-detection'
import type { SyncContextValue } from '@/components/providers/SyncProvider'
import type { SessionDetailContextValue } from '@/components/session-detail/SessionDetailProvider'
import { type LiveQueryRead, noLiveQueryRead, syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { useApprovalStore } from '@/hooks/stores/approvalStore'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { openSharingDialog } from '@/hooks/useArtifactSharingDialog.ui'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { getCreatedFilePaths, isShareableConversationArtifact } from '@/lib/current-artifact-resolver'
import { getSenderPresentation } from '@/lib/sender-presentation'
import { bigintToNumber } from '@/utils/session-transforms'

import {
	conversationEventRenderFallback,
	reportConversationEventRenderError,
} from './ConversationEventRenderBoundary.ui'
import { ConversationEventRow } from './ConversationEventRow.ui'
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
import {
	eventRowNextStepOf,
	navigateToSiblingSession,
	nextStepLookupOf,
	siblingSessionStream,
} from './hooks/useEventRowNextStep.ui'
import { WiredContextCompactionRow } from './WiredContextCompactionRow.ui'

type SessionDetail = SessionDetailContextValue

export const eventQuery = (q: InitialQueryBuilder, sync: SyncContextValue, eventId: string, sessionId: string) =>
	q
		.from({ event: sync.eventsCollection })
		.where(({ event }) => and(eq(event.id, eventId), eq(event.session_id, sessionId)))

const toolResultQuery = (q: InitialQueryBuilder, sync: SyncContextValue, toolId: string, sessionId: string) =>
	q
		.from({ event: sync.eventsCollection })
		// Most selective predicate first: TanStack DB's index intersection seeds from
		// the first conjunct's key set, so leading with session_id copies the whole
		// session's key set (10k+ rows) per evaluation; tool_result_for_id matches ≤1.
		.where(({ event }) => and(eq(event.tool_result_for_id, toolId), eq(event.session_id, sessionId)))

const approvalQuery = (q: InitialQueryBuilder, sync: SyncContextValue, toolId: string, sessionId: string) =>
	q
		.from({ approval: sync.approvalsCollection })
		// Most selective predicate first (see tool-result query above).
		.where(({ approval }) => and(eq(approval.tool_use_id, toolId), eq(approval.session_id, sessionId)))

type ContextOf<Q> = Q extends QueryBuilder<infer C> ? C : never
export type EventContext = ContextOf<ReturnType<typeof eventQuery>>
type ToolResultContext = ContextOf<ReturnType<typeof toolResultQuery>>
type ApprovalContext = ContextOf<ReturnType<typeof approvalQuery>>
export type EventRead = LiveQueryRead<EventContext>
type ToolResultRead = LiveQueryRead<ToolResultContext>
type ApprovalRead = LiveQueryRead<ApprovalContext>

interface DenyingApproval {
	readonly id: string
	readonly toolName: string
}

const NO_TOOL_RESULT = '__no_tool_result__'
const NO_APPROVAL = '__no_approval__'

export const WiredConversationEventRowProps = Schema.Struct({
	eventId: Schema.String,
	sessionId: Schema.String,
	isGroupItem: Schema.optional(Schema.Boolean),
	/** Sequence-derived: false only for the first user message in the stream. */
	canForkFromMessage: Schema.optional(Schema.Boolean),
	presentation: Schema.optional(Schema.Literals(['stream', 'pinned-user-message'])),
	/** `onPinnedUserMessageClick` was given. */
	canClickPinnedUserMessage: Schema.optional(Schema.Boolean),
	// `useSessionDetail()`, read by the React adapter from the session page's provider.
	sessionDetail: opaque<SessionDetail>(),
})

// `onPinnedUserMessageClick` is `ClickedPinnedUserMessage`. `ChangedPushToolCall` is the tool call of a git push this
// row shows (null when it is not one): the card under a push is a sibling of the row, and a view returns one node,
// so whoever places the row draws the card (`WiredGitHubPushCard`) from this id while `showGitHubPushCard` holds.
export const WiredConversationEventRowEvents = UiSchema.TaggedEnum({
	ClickedPinnedUserMessage: {},
	ChangedPushToolCall: { toolCallId: Schema.NullOr(Schema.String) },
})

const WiredConversationEventRowMessage = UiSchema.TaggedEnum({
	ChangedEventRead: { read: opaque<EventRead>() },
	ChangedToolResultRead: { read: opaque<ToolResultRead>() },
	ChangedApprovalRead: { read: opaque<ApprovalRead>() },
	ChangedMembers: { members: opaque<OrgMembersState>() },
	ChangedFocus: { isFocused: Schema.Boolean },
	ChangedApprovingApprovalId: { approvingApprovalId: Schema.NullOr(Schema.String) },
	ChangedDenyingApproval: { denyingApproval: opaque<DenyingApproval | null>() },
	ChangedDenyFeedbackText: { denyFeedbackText: Schema.NullOr(Schema.String) },
	ChangedSiblingSessionId: { siblingSessionId: Schema.NullOr(Schema.String) },
	ChangedFocusEventRow: { eventId: Schema.NullOr(Schema.String) },
	EnteredCompactionRow: { eventId: Schema.String },
	LeftCompactionRow: {},
	RequestedModalEventRow: {},
	RequestedOpenFileEventRow: { filePath: Schema.String },
	RequestedApproveEventRow: { approvalId: Schema.String },
	RequestedApproveWithSuggestionsEventRow: { approvalId: Schema.String, applied: opaque<PermissionUpdate[]>() },
	RequestedStartDenyEventRow: {},
	RequestedCancelDenyEventRow: {},
	RequestedSubmitDenyEventRow: {},
	RequestedCopyEventRow: { content: Schema.String },
	RequestedForkEventRow: { eventId: Schema.String },
	RequestedNextStepEventRow: { eventId: Schema.String, suggestion: opaque<NextStepSuggestion>() },
	RequestedViewArtifactEventRow: {},
	RequestedShareArtifactEventRow: {},
	ClickedPinnedUserMessageEventRow: {},
	RequestedOpenArtifactEventRow: { artifactId: Schema.String },
	FailedRenderEvent: { failure: opaque<AsyncResult.Failure<never, unknown>>() },
})

// What the row did through the session page's callbacks, the approval handlers and the router: each is an Effect
// built in `update` and run here.
const RunEventRowEffect = Command.make(
	'app/conversation-stream/RunWiredEventRowEffect',
	{ args: { run: opaque<Effect.Effect<void>>() } },
	({ run }) => run.pipe(Effect.as(Component.noop)),
)

const FocusEventRow = Command.make(
	'app/conversation-stream/FocusWiredEventRow',
	{ args: { eventId: Schema.NullOr(Schema.String) } },
	({ eventId }) =>
		Effect.sync(() => useFocusStore.getState().setFocusedEventId(eventId, 'mouse')).pipe(Effect.as(Component.noop)),
)

// `componentDidCatch`: the log line and the Sentry report.
const ReportEventRenderError = Command.make(
	'app/conversation-stream/ReportWiredEventRenderError',
	{
		args: {
			event: opaque<ConversationEvent>(),
			failure: opaque<AsyncResult.Failure<never, unknown>>(),
		},
	},
	({ event, failure }) => reportConversationEventRenderError({ event, failure }).pipe(Effect.as(Component.noop)),
)

// getState() read: subscribing to focusSource would re-render every visible row whenever the input mode flips
// between mouse and keyboard.
const shouldIgnoreMouseEvent = () => useFocusStore.getState().focusSource !== 'mouse'

interface Reads {
	readonly eventRead: EventRead
	readonly toolResultRead: ToolResultRead
	readonly approvalRead: ApprovalRead
	readonly members: OrgMembersState
}

const toolIdOf = (reads: Pick<Reads, 'eventRead'>): string | undefined =>
	reads.eventRead.data?.[0]?.tool_call_id ?? undefined

const eventOf = (reads: Reads, sessionDetail: SessionDetail): ConversationEvent | null => {
	const eventRow = reads.eventRead.data?.[0]
	if (!eventRow) {
		return null
	}
	const directToolResult = reads.toolResultRead.data?.[0]
	const approval = reads.approvalRead.data?.[0]
	const toolId = eventRow.tool_call_id ?? undefined
	const contextualToolResult = toolId ? sessionDetail.conversation.toolResultsByKey[toolId] : undefined

	return {
		id: eventRow.id,
		sessionId: eventRow.session_id,
		// SAFETY: the column holds the event type the conversation stream understands.
		eventType: eventRow.event_type as ConversationEvent['eventType'],
		// SAFETY: the column holds the role the conversation stream understands.
		role: eventRow.role as ConversationEvent['role'],
		content: eventRow.content ?? undefined,
		sender: eventRow.user_id ? getSenderPresentation(reads.members.membersMap.get(eventRow.user_id)) : undefined,
		toolId: eventRow.tool_call_id ?? undefined,
		toolName: eventRow.tool_name ?? undefined,
		toolInputJson: eventRow.tool_input_json
			? typeof eventRow.tool_input_json === 'string'
				? eventRow.tool_input_json
				: JSON.stringify(eventRow.tool_input_json)
			: undefined,
		parentToolUseId: eventRow.parent_tool_use_id ?? undefined,
		toolResultForId: eventRow.tool_result_for_id ?? undefined,
		toolResultContent: eventRow.tool_result_content ?? undefined,
		isCompleted:
			eventRow.event_type === 'tool_call' && eventRow.tool_call_id
				? !!directToolResult || !!contextualToolResult
				: undefined,
		approvalId: approval?.id,
		// SAFETY: the column holds the approval status the conversation stream understands.
		approvalStatus: approval?.status as ConversationEvent['approvalStatus'],
		// SAFETY: the column holds the permission suggestions the conversation stream understands.
		suggestions: approval?.suggestions as ConversationEvent['suggestions'],
		createdAt: new Date(bigintToNumber(eventRow.created_at) ?? Date.now()),
		nextStepSuggestion: eventRow.next_step_suggestion
			? typeof eventRow.next_step_suggestion === 'string'
				? JSON.parse(eventRow.next_step_suggestion)
				: // SAFETY: the column holds the next step suggestion the conversation stream understands.
					(eventRow.next_step_suggestion as ConversationEvent['nextStepSuggestion'])
			: undefined,
	}
}

const toolResultOf = (reads: Reads, sessionDetail: SessionDetail): ConversationEvent | undefined => {
	const toolId = toolIdOf(reads)
	const contextualToolResult = toolId ? sessionDetail.conversation.toolResultsByKey[toolId] : undefined
	const directToolResult = reads.toolResultRead.data?.[0]
	if (!directToolResult) {
		return contextualToolResult
	}

	return {
		id: directToolResult.id,
		sessionId: directToolResult.session_id,
		// SAFETY: the column holds the event type the conversation stream understands.
		eventType: directToolResult.event_type as ConversationEvent['eventType'],
		// SAFETY: the column holds the role the conversation stream understands.
		role: directToolResult.role as ConversationEvent['role'],
		content: directToolResult.content ?? undefined,
		toolResultForId: directToolResult.tool_result_for_id ?? undefined,
		toolResultContent: directToolResult.tool_result_content ?? undefined,
		parentToolUseId: directToolResult.parent_tool_use_id ?? undefined,
		createdAt: new Date(bigintToNumber(directToolResult.created_at) ?? Date.now()),
	}
}

const currentArtifactOf = (
	event: ConversationEvent | null,
	toolResult: ConversationEvent | undefined,
	sessionDetail: SessionDetail,
) => {
	if (!event) {
		return null
	}
	const matches = getCreatedFilePaths(event, toolResult)
		.map(sessionDetail.artifactPanel.resolveCurrentArtifact)
		.filter((artifact) => artifact !== null)
	const uniqueMatches = new Map(matches.map((artifact) => [artifact.id, artifact]))
	return uniqueMatches.size === 1 ? (uniqueMatches.values().next().value ?? null) : null
}

const nextStepInputOf = (event: ConversationEvent | null, sessionId: string, sessionDetail: SessionDetail) => ({
	event,
	taskId: sessionDetail.session.task_id,
	sessionId,
	targetLabel: sessionDetail.autoAdvance.autoAdvanceConfig.targetLabel,
	nextStepName: sessionDetail.autoAdvance.autoAdvanceConfig.nextStepName,
	isAutoAdvanceEnabled: sessionDetail.autoAdvance.isAutoAdvanceEnabled,
})

// The tool call of the git push this row shows, regardless of whether the stream wants its card here.
const pushToolCallIdOf = (reads: Reads, sessionDetail: SessionDetail): string | null => {
	const event = eventOf(reads, sessionDetail)
	return event?.toolId && isGitPushToolCall(event) ? event.toolId : null
}

/**
 * Wired event row. The virtualized parent passes stable IDs and layout flags; this leaf queries its
 * event/result/approval and reads session actions from the session detail it is given.
 *
 * Draw it as `WiredConversationEventRow(h, { key, props: { eventId, sessionId, isGroupItem?, canForkFromMessage?,
 * presentation?, canClickPinnedUserMessage?, sessionDetail }, onEmit: { ClickedPinnedUserMessage: () => msg,
 * ChangedPushToolCall: ({ toolCallId }) => msg } })`. Draw `WiredGitHubPushCard` after it for the toolCallId of the last
 * `ChangedPushToolCall` while the stream wants the card under this row.
 */
export const WiredConversationEventRow = Html.component({
	name: 'WiredConversationEventRow',
	props: WiredConversationEventRowProps,
	model: Schema.Struct({
		eventRead: opaque<EventRead>(),
		toolResultRead: opaque<ToolResultRead>(),
		approvalRead: opaque<ApprovalRead>(),
		members: opaque<OrgMembersState>(),
		isFocused: Schema.Boolean,
		approvingApprovalId: Schema.NullOr(Schema.String),
		denyingApproval: opaque<DenyingApproval | null>(),
		denyFeedbackText: Schema.NullOr(Schema.String),
		siblingSessionId: Schema.NullOr(Schema.String),
		pushToolCallId: Schema.NullOr(Schema.String),
	}),
	message: WiredConversationEventRowMessage,
	events: WiredConversationEventRowEvents,
}).make({
	init: ($) => ({
		eventRead: noLiveQueryRead<EventContext>(),
		toolResultRead: noLiveQueryRead<ToolResultContext>(),
		approvalRead: noLiveQueryRead<ApprovalContext>(),
		members: { membersMap: new Map(), isLoading: true },
		isFocused: useFocusStore.getState().focusedEventId === $.props.eventId,
		approvingApprovalId: useApprovalStore.getState().approvingApprovalId,
		denyingApproval: useApprovalStore.getState().denyingApproval,
		denyFeedbackText: useApprovalStore.getState().denyFeedbackText,
		siblingSessionId: null,
		pushToolCallId: null,
	}),
	update: {
		ChangedEventRead: ($, { read }) => {
			const next = pushToolCallIdOf({ ...$.model, eventRead: read }, $.props.sessionDetail)
			return next === $.model.pushToolCallId
				? $.evolve({ eventRead: read })
				: $.evolve({ eventRead: read, pushToolCallId: next }).emit(
						WiredConversationEventRowEvents.ChangedPushToolCall({ toolCallId: next }),
					)
		},
		ChangedToolResultRead: ($, { read }) => {
			const next = pushToolCallIdOf({ ...$.model, toolResultRead: read }, $.props.sessionDetail)
			return next === $.model.pushToolCallId
				? $.evolve({ toolResultRead: read })
				: $.evolve({ toolResultRead: read, pushToolCallId: next }).emit(
						WiredConversationEventRowEvents.ChangedPushToolCall({ toolCallId: next }),
					)
		},
		ChangedApprovalRead: ($, { read }) => $.evolve({ approvalRead: read }),
		ChangedMembers: ($, { members }) => $.evolve({ members }),
		ChangedFocus: ($, { isFocused }) => $.evolve({ isFocused }),
		ChangedApprovingApprovalId: ($, { approvingApprovalId }) => $.evolve({ approvingApprovalId }),
		ChangedDenyingApproval: ($, { denyingApproval }) => $.evolve({ denyingApproval }),
		ChangedDenyFeedbackText: ($, { denyFeedbackText }) => $.evolve({ denyFeedbackText }),
		ChangedSiblingSessionId: ($, { siblingSessionId }) => $.evolve({ siblingSessionId }),
		ChangedFocusEventRow: ($, { eventId }) => $.run(FocusEventRow.make({ eventId })),
		EnteredCompactionRow: ($, { eventId }) => $.run(FocusEventRow.make({ eventId })),
		LeftCompactionRow: ($) => $.run(FocusEventRow.make({ eventId: null })),
		RequestedModalEventRow: ($) => {
			const { sessionDetail } = $.props
			const event = eventOf($.model, sessionDetail)
			if (!event) {
				return $.model
			}
			return $.run(RunEventRowEffect.make({ run: Effect.sync(() => sessionDetail.handleRequestModal(event)) }))
		},
		RequestedOpenFileEventRow: ($, { filePath }) =>
			$.run(
				RunEventRowEffect.make({
					run: Effect.sync(() => $.props.sessionDetail.handleOpenFile(filePath)),
				}),
			),
		RequestedApproveEventRow: ($, { approvalId }) =>
			$.run(RunEventRowEffect.make({ run: approveEventApproval(approvalId) })),
		RequestedApproveWithSuggestionsEventRow: ($, { approvalId, applied }) =>
			$.run(RunEventRowEffect.make({ run: approveEventApprovalWithSuggestions(approvalId, applied) })),
		RequestedStartDenyEventRow: ($) =>
			$.run(
				RunEventRowEffect.make({
					run: startEventApprovalDeny(eventOf($.model, $.props.sessionDetail)),
				}),
			),
		RequestedCancelDenyEventRow: ($) => $.run(RunEventRowEffect.make({ run: cancelEventApprovalDeny() })),
		RequestedSubmitDenyEventRow: ($) => $.run(RunEventRowEffect.make({ run: submitEventApprovalDeny() })),
		RequestedCopyEventRow: ($, { content }) =>
			$.run(
				RunEventRowEffect.make({
					run: Effect.sync(() => $.props.sessionDetail.handleCopy(content)),
				}),
			),
		RequestedForkEventRow: ($, { eventId }) =>
			$.run(
				RunEventRowEffect.make({
					run: Effect.sync(() => $.props.sessionDetail.fork.handleForkFromMessage(eventId)),
				}),
			),
		RequestedNextStepEventRow: ($, { eventId, suggestion }) => {
			const { sessionDetail } = $.props
			const { siblingSessionId } = $.model
			return $.run(
				RunEventRowEffect.make({
					run: siblingSessionId
						? navigateToSiblingSession(siblingSessionId)
						: Effect.sync(() => sessionDetail.nextStep.handleRowProceedToNextStep(eventId, suggestion)),
				}),
			)
		},
		RequestedViewArtifactEventRow: ($) => {
			const { sessionDetail } = $.props
			const event = eventOf($.model, sessionDetail)
			const artifact = currentArtifactOf(event, toolResultOf($.model, sessionDetail), sessionDetail)
			return artifact
				? $.run(
						RunEventRowEffect.make({
							run: Effect.sync(() => sessionDetail.artifactPanel.handleArtifactClick(artifact.id)),
						}),
					)
				: $.model
		},
		RequestedShareArtifactEventRow: ($) => {
			const { sessionDetail } = $.props
			const event = eventOf($.model, sessionDetail)
			const artifact = currentArtifactOf(event, toolResultOf($.model, sessionDetail), sessionDetail)
			return artifact
				? $.run(
						RunEventRowEffect.make({
							run: openSharingDialog({ artifactId: artifact.id, source: 'conversation' }),
						}),
					)
				: $.model
		},
		ClickedPinnedUserMessageEventRow: ($) => $.emit(WiredConversationEventRowEvents.ClickedPinnedUserMessage()),
		RequestedOpenArtifactEventRow: ($, { artifactId }) =>
			$.run(
				RunEventRowEffect.make({
					run: Effect.sync(() => $.props.sessionDetail.artifactPanel.handleArtifactClick(artifactId)),
				}),
			),
		FailedRenderEvent: ($, { failure }) => {
			const event = eventOf($.model, $.props.sessionDetail)
			return event ? $.run(ReportEventRenderError.make({ event, failure })) : $.model
		},
	},
	subscriptions: ({ model, props }) => {
		const { eventId, sessionId, sessionDetail } = props
		const toolId = toolIdOf(model)
		const lookup = nextStepLookupOf(nextStepInputOf(eventOf(model, sessionDetail), sessionId, sessionDetail))
		return [
			Subscription.make('event', [eventId, sessionId], ([eventId, sessionId]) =>
				syncLiveQueryStream((q, sync) => eventQuery(q, sync, eventId, sessionId)).pipe(
					Stream.map((read) => WiredConversationEventRowMessage.ChangedEventRead({ read })),
				),
			),
			Subscription.make('tool-result', [toolId ?? NO_TOOL_RESULT, sessionId], ([toolResultForId, sessionId]) =>
				syncLiveQueryStream((q, sync) => toolResultQuery(q, sync, toolResultForId, sessionId)).pipe(
					Stream.map((read) => WiredConversationEventRowMessage.ChangedToolResultRead({ read })),
				),
			),
			Subscription.make('approval', [toolId ?? NO_APPROVAL, sessionId], ([toolUseId, sessionId]) =>
				syncLiveQueryStream((q, sync) => approvalQuery(q, sync, toolUseId, sessionId)).pipe(
					Stream.map((read) => WiredConversationEventRowMessage.ChangedApprovalRead({ read })),
				),
			),
			Subscription.make(
				'members',
				orgMembersStream().pipe(
					Stream.map((members) => WiredConversationEventRowMessage.ChangedMembers({ members })),
				),
			),
			Subscription.make('focus', [eventId], ([eventId]) =>
				zustandStream(useFocusStore, (state) => state.focusedEventId === eventId).pipe(
					Stream.map((isFocused) => WiredConversationEventRowMessage.ChangedFocus({ isFocused })),
				),
			),
			Subscription.make(
				'approving',
				approvingApprovalIdStream().pipe(
					Stream.map((approvingApprovalId) =>
						WiredConversationEventRowMessage.ChangedApprovingApprovalId({ approvingApprovalId }),
					),
				),
			),
			Subscription.make(
				'denying',
				denyingApprovalStream().pipe(
					Stream.map((denyingApproval) =>
						WiredConversationEventRowMessage.ChangedDenyingApproval({ denyingApproval }),
					),
				),
			),
			Subscription.make(
				'deny-feedback',
				denyFeedbackTextStream().pipe(
					Stream.map((denyFeedbackText) =>
						WiredConversationEventRowMessage.ChangedDenyFeedbackText({ denyFeedbackText }),
					),
				),
			),
			Subscription.make(
				'sibling',
				[lookup.taskId, lookup.targetLabel, lookup.cutoffMs, lookup.excludeSessionId],
				([taskId, targetLabel, cutoffMs, excludeSessionId]) =>
					siblingSessionStream({ taskId, targetLabel, cutoffMs, excludeSessionId }).pipe(
						Stream.map((siblingSessionId) =>
							WiredConversationEventRowMessage.ChangedSiblingSessionId({ siblingSessionId }),
						),
					),
			),
		]
	},
	view: (h, model) => {
		const { sessionDetail, presentation = 'stream' } = h.props
		const event = eventOf(model, sessionDetail)
		if (!event) {
			return h.text('')
		}

		const compaction = parseContextCompaction(event)
		if (compaction) {
			return WiredContextCompactionRow(h, {
				props: {
					eventId: event.id,
					payload: compaction,
					isFocused: model.isFocused,
					summary: sessionDetail.conversation.compactionSummaries.get(event.id),
					shouldIgnoreMouseEvent,
				},
				onEmit: {
					EnteredPointer: ({ eventId: enteredId }) =>
						WiredConversationEventRowMessage.EnteredCompactionRow({ eventId: enteredId }),
					LeftPointer: () => WiredConversationEventRowMessage.LeftCompactionRow(),
				},
			})
		}

		const toolResult = toolResultOf(model, sessionDetail)
		const currentArtifact = currentArtifactOf(event, toolResult, sessionDetail)
		const nextStep = eventRowNextStepOf({
			siblingSessionId: model.siblingSessionId,
			nextStepName: sessionDetail.autoAdvance.autoAdvanceConfig.nextStepName,
			isAutoAdvanceEnabled: sessionDetail.autoAdvance.isAutoAdvanceEnabled,
		})

		return ConversationEventRow(h, {
			props: {
				event,
				toolResult,
				isFocused: model.isFocused,
				isGroupItem: h.props.isGroupItem ?? false,
				presentation,
				canClickPinnedUserMessage: h.props.canClickPinnedUserMessage ?? false,
				workingDir: sessionDetail.session.working_directory ?? undefined,
				sessionTaskId: sessionDetail.session.task_id,
				shouldIgnoreMouseEvent,
				canRequestModal: true,
				canOpenFile: true,
				canApprove: true,
				canApproveWithSuggestions: true,
				canCancelDeny: true,
				canSubmitDeny: true,
				isApproving: model.approvingApprovalId === event.approvalId,
				isDenying: model.denyingApproval?.id === event.approvalId,
				hasDenyFeedback: !!model.denyFeedbackText?.trim(),
				canCopy: true,
				canFork:
					sessionDetail.canManageSession &&
					(h.props.canForkFromMessage ?? true) &&
					sessionDetail.fork.canFork,
				canProceedToNextStep: true,
				isApprovalActionsHidden: !sessionDetail.canResolveApproval,
				isNextStepHidden: !sessionDetail.canSendPromptToHost,
				nextStepVariant: nextStep.nextStepVariant,
				nextStepLabelOverride: nextStep.nextStepLabelOverride,
				nextStepDisabled: nextStep.nextStepDisabled,
				canViewArtifact: currentArtifact !== null,
				canShareArtifact: currentArtifact !== null && isShareableConversationArtifact(currentArtifact),
			},
			onEmit: {
				ChangedFocus: ({ eventId: focusedEventId }) =>
					WiredConversationEventRowMessage.ChangedFocusEventRow({ eventId: focusedEventId }),
				RequestedModal: () => WiredConversationEventRowMessage.RequestedModalEventRow(),
				RequestedOpenFile: ({ filePath }) =>
					WiredConversationEventRowMessage.RequestedOpenFileEventRow({ filePath }),
				RequestedApprove: ({ approvalId }) =>
					WiredConversationEventRowMessage.RequestedApproveEventRow({ approvalId }),
				RequestedApproveWithSuggestions: ({ approvalId, applied }) =>
					WiredConversationEventRowMessage.RequestedApproveWithSuggestionsEventRow({ approvalId, applied }),
				RequestedStartDeny: () => WiredConversationEventRowMessage.RequestedStartDenyEventRow(),
				RequestedCancelDeny: () => WiredConversationEventRowMessage.RequestedCancelDenyEventRow(),
				RequestedSubmitDeny: () => WiredConversationEventRowMessage.RequestedSubmitDenyEventRow(),
				RequestedCopy: ({ content }) => WiredConversationEventRowMessage.RequestedCopyEventRow({ content }),
				RequestedFork: ({ eventId: forkEventId }) =>
					WiredConversationEventRowMessage.RequestedForkEventRow({ eventId: forkEventId }),
				RequestedNextStep: ({ eventId: nextStepEventId, suggestion }) =>
					WiredConversationEventRowMessage.RequestedNextStepEventRow({
						eventId: nextStepEventId,
						suggestion,
					}),
				RequestedViewArtifact: () => WiredConversationEventRowMessage.RequestedViewArtifactEventRow(),
				RequestedShareArtifact: () => WiredConversationEventRowMessage.RequestedShareArtifactEventRow(),
				ClickedPinnedUserMessage: () => WiredConversationEventRowMessage.ClickedPinnedUserMessageEventRow(),
				RequestedOpenArtifact: ({ artifactId }) =>
					WiredConversationEventRowMessage.RequestedOpenArtifactEventRow({ artifactId }),
			},
			fallback: conversationEventRenderFallback(h, event),
			onFailure: (failure) => WiredConversationEventRowMessage.FailedRenderEvent({ failure }),
		})
	},
})
