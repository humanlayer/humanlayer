import { UiSchema } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { PermissionUpdate } from '@humanlayer/db/zodschemas/permission-update'
import {
	type ContextCompactionPayload,
	type ConversationEvent,
	parseContextCompaction,
} from '@humanlayer/ui/components/conversation-stream'
import { ContextCompactionRow } from '@humanlayer/ui/components/conversation-stream/context-compaction-row.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema } from 'effect'
import { ChevronDown } from 'lucide'

import type { MobileBreadcrumbDetail } from '@/mobile/components/pure/MobileBreadcrumb.ui'
import { MobileBreadcrumb } from '@/mobile/components/pure/MobileBreadcrumb.ui'
import { MobileMessageRow } from '@/mobile/components/pure/MobileMessageRow.ui'
import type { MobileQueuedMessage } from '@/mobile/components/pure/MobileQueuedMessages.ui'
import { MobileQueuedMessages } from '@/mobile/components/pure/MobileQueuedMessages.ui'
import { MobileThinkingRow } from '@/mobile/components/pure/MobileThinkingRow.ui'
import { MobileToolGroup } from '@/mobile/components/pure/MobileToolGroup.ui'
import { MobileStickToBottom } from '@/mobile/hooks/useMobileStickToBottom.ui'
import { MobileAppLayout } from '@/mobile/layouts/MobileAppLayout.ui'
import { COMPACTED_HISTORY_PAGE_SIZE, getCompactedHistory, revealedHistoryStart } from '@/utils/compacted-history'
import { isThinkingEvent } from '@/utils/mobile-conversation-events'

/** A rendered slice of the conversation stream: a grouped run of tool calls, a
 * dim thinking line, or a plain message/approval/error row. */
type StreamItem =
	| { kind: 'group'; id: string; events: ConversationEvent[] }
	| { kind: 'thinking'; id: string; event: ConversationEvent; durationSeconds: number | null; isStreaming: boolean }
	| { kind: 'message'; id: string; event: ConversationEvent }
	| { kind: 'compaction'; id: string; payload: ContextCompactionPayload }

// Same fold as the React file: consecutive tool calls share one group, keyed by the first call's id.
function buildStreamItems(rootEvents: ReadonlyArray<ConversationEvent>): StreamItem[] {
	const items: StreamItem[] = []
	let group: ConversationEvent[] | null = null

	const flushGroup = () => {
		if (group && group.length > 0) {
			const firstEvent = group[0]
			if (firstEvent !== undefined) {
				items.push({ kind: 'group', id: firstEvent.id, events: group })
			}
		}
		group = null
	}

	rootEvents.forEach((event, index) => {
		if (event.eventType === 'tool_call') {
			if (!group) {
				group = []
			}
			group.push(event)
			return
		}

		flushGroup()

		const compaction = parseContextCompaction(event)
		if (compaction) {
			items.push({ kind: 'compaction', id: event.id, payload: compaction })
			return
		}

		if (isThinkingEvent(event)) {
			const next = rootEvents[index + 1]
			const isStreaming = index === rootEvents.length - 1
			let durationSeconds: number | null = null
			if (next) {
				const delta = Math.round((next.createdAt.getTime() - event.createdAt.getTime()) / 1000)
				durationSeconds = Number.isFinite(delta) && delta > 0 ? delta : null
			}
			items.push({ kind: 'thinking', id: event.id, event, durationSeconds, isStreaming })
			return
		}

		items.push({ kind: 'message', id: event.id, event })
	})

	flushGroup()
	return items
}

const toggled = (set: ReadonlySet<string>, id: string): ReadonlySet<string> => {
	const next = new Set(set)
	if (next.has(id)) {
		next.delete(id)
	} else {
		next.add(id)
	}
	return next
}

const IdSet = opaque<ReadonlySet<string>>()

export const MobileSessionStreamProps = Schema.Struct({
	events: opaque<ReadonlyArray<ConversationEvent>>(),
	toolResultsByKey: Schema.optional(opaque<Record<string, ConversationEvent>>()),
	compactionSummaries: Schema.optional(opaque<ReadonlyMap<string, string>>()),
	workingDir: Schema.optional(Schema.String),
	fileSnapshots: Schema.optional(opaque<Record<string, string>>()),
	/** Stands for the React file's optional `onOpenFile`. */
	canOpenFile: Schema.optional(Schema.Boolean),
	approvalActionsHidden: Schema.optional(Schema.Boolean),
	approvingApprovalId: Schema.optional(Schema.NullOr(Schema.String)),
	denyingApprovalId: Schema.optional(Schema.NullOr(Schema.String)),
	showSenderNames: Schema.optional(Schema.Boolean),
})

export const MobileSessionStreamEvents = UiSchema.TaggedEnum({
	RequestedOpenFile: { filePath: Schema.String },
	RequestedApprove: { approvalId: Schema.String },
	RequestedDeny: { approvalId: Schema.String },
	RequestedApproveWithSuggestions: { approvalId: Schema.String, applied: opaque<PermissionUpdate[]>() },
	RequestedCancelDeny: {},
})

const MobileSessionStreamMessage = UiSchema.TaggedEnum({
	ToggledEvent: { id: Schema.String },
	ToggledGroup: { id: Schema.String },
	ToggledThinking: { id: Schema.String },
	ToggledSummary: { id: Schema.String },
	ToggledCompactedHistory: {},
	RevealedOlder: { count: Schema.Number },
	RevealedAll: { count: Schema.Number },
	OpenedFile: { filePath: Schema.String },
	Approved: { approvalId: Schema.String },
	Denied: { approvalId: Schema.String },
	ApprovedWithSuggestions: { approvalId: Schema.String, applied: opaque<PermissionUpdate[]>() },
	CancelledDeny: {},
})
const Msg = MobileSessionStreamMessage

// The stream half of the page: owns every expansion state (tool rows, tool groups, thinking rows, compaction summaries,
// the folded history) and the stick-to-bottom scroll container.
export const MobileSessionStream = Html.component({
	name: 'MobileSessionStream',
	props: MobileSessionStreamProps,
	model: Schema.Struct({
		expandedEventIds: IdSet,
		expandedGroupIds: IdSet,
		expandedThinkingIds: IdSet,
		expandedSummaryIds: IdSet,
		isCompactedHistoryExpanded: Schema.Boolean,
		revealedHistoryCount: Schema.optional(Schema.Number),
	}),
	message: MobileSessionStreamMessage,
	events: MobileSessionStreamEvents,
}).make({
	init: () => ({
		expandedEventIds: new Set<string>(),
		expandedGroupIds: new Set<string>(),
		expandedThinkingIds: new Set<string>(),
		expandedSummaryIds: new Set<string>(),
		isCompactedHistoryExpanded: false,
		revealedHistoryCount: undefined,
	}),
	update: {
		ToggledEvent: ($, { id }) => $.evolve({ expandedEventIds: (set) => toggled(set, id) }),
		ToggledGroup: ($, { id }) => $.evolve({ expandedGroupIds: (set) => toggled(set, id) }),
		ToggledThinking: ($, { id }) => $.evolve({ expandedThinkingIds: (set) => toggled(set, id) }),
		ToggledSummary: ($, { id }) => $.evolve({ expandedSummaryIds: (set) => toggled(set, id) }),
		ToggledCompactedHistory: ($) => $.evolve({ isCompactedHistoryExpanded: (expanded) => !expanded }),
		RevealedOlder: ($, { count }) => $.evolve({ revealedHistoryCount: () => count }),
		RevealedAll: ($, { count }) => $.evolve({ revealedHistoryCount: () => count }),
		OpenedFile: ($, { filePath }) => $.emit(MobileSessionStreamEvents.RequestedOpenFile({ filePath })),
		Approved: ($, { approvalId }) => $.emit(MobileSessionStreamEvents.RequestedApprove({ approvalId })),
		Denied: ($, { approvalId }) => $.emit(MobileSessionStreamEvents.RequestedDeny({ approvalId })),
		ApprovedWithSuggestions: ($, { approvalId, applied }) =>
			$.emit(MobileSessionStreamEvents.RequestedApproveWithSuggestions({ approvalId, applied })),
		CancelledDeny: ($) => $.emit(MobileSessionStreamEvents.RequestedCancelDeny()),
	},
	view: (h, model) => {
		const {
			events,
			toolResultsByKey,
			compactionSummaries,
			workingDir,
			fileSnapshots,
			canOpenFile = false,
			approvalActionsHidden = false,
			approvingApprovalId,
			denyingApprovalId,
			showSenderNames = false,
		} = h.props
		const { isCompactedHistoryExpanded, revealedHistoryCount } = model

		const rootEvents = events.filter((e) => e.eventType !== 'tool_result')
		const compactedHistory = getCompactedHistory([...rootEvents])
		let revealedHistoryStartIndex = 0
		if (compactedHistory !== null) {
			revealedHistoryStartIndex = isCompactedHistoryExpanded
				? revealedHistoryStart(compactedHistory, revealedHistoryCount)
				: compactedHistory.foldedCount
		}
		const revealedCount = compactedHistory === null ? 0 : compactedHistory.foldedCount - revealedHistoryStartIndex
		const isHistoryTruncated =
			compactedHistory !== null && isCompactedHistoryExpanded && revealedCount < compactedHistory.foldedCount
		const streamItems = buildStreamItems(rootEvents.slice(revealedHistoryStartIndex))

		const onOpenFile = canOpenFile ? (filePath: string) => Msg.OpenedFile({ filePath }) : undefined
		const onApprove = (approvalId: string) => Msg.Approved({ approvalId })
		const onDeny = (approvalId: string) => Msg.Denied({ approvalId })
		const onApproveWithSuggestions = (approvalId: string, applied: PermissionUpdate[]) =>
			Msg.ApprovedWithSuggestions({ approvalId, applied })

		const renderItem = (item: StreamItem) => {
			if (item.kind === 'group') {
				return MobileToolGroup(h, {
					events: item.events,
					toolResultsByKey,
					workingDir,
					fileSnapshots,
					onOpenFile,
					onApprove,
					onDeny,
					onApproveWithSuggestions,
					approvalActionsHidden,
					approvingApprovalId,
					denyingApprovalId,
					onCancelDeny: Msg.CancelledDeny(),
					collapsed: !model.expandedGroupIds.has(item.id),
					onToggleCollapsed: Msg.ToggledGroup({ id: item.id }),
					expandedEventIds: model.expandedEventIds,
					onToggleExpand: (eventId) => Msg.ToggledEvent({ id: eventId }),
				}).key(item.id)
			}
			if (item.kind === 'compaction') {
				const summary = compactionSummaries?.get(item.id)
				return ContextCompactionRow(h, {
					payload: item.payload,
					eventId: item.id,
					summary,
					isSummaryExpanded: model.expandedSummaryIds.has(item.id),
					onToggleSummary: summary === undefined ? undefined : Msg.ToggledSummary({ id: item.id }),
				}).key(item.id)
			}
			if (item.kind === 'thinking') {
				return MobileThinkingRow(h, {
					event: item.event,
					durationSeconds: item.durationSeconds,
					isStreaming: item.isStreaming,
					isExpanded: model.expandedThinkingIds.has(item.id),
					onToggleExpand: Msg.ToggledThinking({ id: item.id }),
				}).key(item.id)
			}
			const event = item.event
			return MobileMessageRow(h, {
				key: event.id,
				event,
				toolResult: event.toolId ? toolResultsByKey?.[event.toolId] : undefined,
				workingDir,
				fileSnapshots,
				onOpenFile,
				onApprove,
				onDeny,
				onApproveWithSuggestions,
				approvalActionsHidden,
				isApproving: !!event.approvalId && event.approvalId === approvingApprovalId,
				isDenying: !!event.approvalId && event.approvalId === denyingApprovalId,
				onCancelDeny: Msg.CancelledDeny(),
				showSenderName: showSenderNames,
				isExpanded: model.expandedEventIds.has(event.id),
				onToggleExpand: Msg.ToggledEvent({ id: event.id }),
			})
		}

		const historyHeader = (history: { foldedCount: number }) =>
			h.div.class('flex flex-col px-4 py-3 text-xs text-muted-foreground').children(
				h.button
					.attrs({ type: 'button', 'aria-expanded': String(isCompactedHistoryExpanded) })
					.on('click', Msg.ToggledCompactedHistory())
					.class('flex items-center gap-2 text-left uppercase tracking-wider')
					.children(
						Icon(h, 'ChevronDown', ChevronDown, {
							class: cn('h-3 w-3 transition-transform', !isCompactedHistoryExpanded && '-rotate-90'),
						}),
						h.span.children(
							h.span.class('normal-case').children(history.foldedCount.toLocaleString()),
							' ',
							history.foldedCount === 1 ? 'event' : 'events',
							' compacted',
						),
						isHistoryTruncated &&
							h.span
								.class('text-muted-foreground/60 normal-case tracking-normal')
								.children('· showing last ', revealedCount.toLocaleString()),
					),
				isHistoryTruncated &&
					h.div.class('flex items-center gap-3 pl-5 pt-1').children(
						h.button
							.attr('type', 'button')
							.class('text-[var(--terminal-accent)]')
							.on('click', Msg.RevealedOlder({ count: revealedCount + COMPACTED_HISTORY_PAGE_SIZE }))
							.children(
								'Show ',
								Math.min(
									COMPACTED_HISTORY_PAGE_SIZE,
									history.foldedCount - revealedCount,
								).toLocaleString(),
								' older',
							),
						h.button
							.attr('type', 'button')
							.on('click', Msg.RevealedAll({ count: history.foldedCount }))
							.children('Show all'),
					),
			)

		return h.div
			.class('flex-1 overflow-y-auto overscroll-contain')
			.onMount(MobileStickToBottom())
			.children(
				rootEvents.length === 0
					? h.div
							.class('flex flex-col items-center justify-center h-full px-6 text-center gap-2')
							.children(h.p.class('text-sm text-muted-foreground').children('No messages yet.'))
					: h.div
							.class('flex flex-col py-1')
							.children(compactedHistory && historyHeader(compactedHistory), streamItems.map(renderItem)),
			)
	},
})

// Mobile session detail page: layout + breadcrumb + the message stream + queued messages + composer. `composer`,
// `artifactTrigger` (breadcrumb right slot) and `artifactSheet` (at the root) are children drawn by the caller; each
// callback returns the caller's message.
//   MobileSessionDetailPage(h, { sessionId, sessionTitle, events, composer: [...], onBack: ClickedBack(),
//     onApprove: (id) => Approved({ id }), onDeny: ..., onApproveWithSuggestions: ..., onCancelDeny: CancelledDeny() })
export const MobileSessionDetailPage = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly sessionId: string
		readonly sessionTitle: string
		readonly sessionHostName?: string | null | undefined
		readonly isSessionHostOffline?: boolean | undefined
		readonly onBack: Msg
		readonly events: ReadonlyArray<ConversationEvent>
		readonly toolResultsByKey?: Record<string, ConversationEvent> | undefined
		readonly compactionSummaries?: ReadonlyMap<string, string> | undefined
		readonly workingDir?: string | undefined
		readonly fileSnapshots?: Record<string, string> | undefined
		readonly onOpenFile?: ((filePath: string) => Msg) | undefined
		readonly onApprove: (approvalId: string) => Msg
		readonly onDeny: (approvalId: string) => Msg
		readonly onApproveWithSuggestions: (approvalId: string, applied: PermissionUpdate[]) => Msg
		readonly approvalActionsHidden?: boolean | undefined
		readonly approvingApprovalId?: string | null | undefined
		readonly denyingApprovalId?: string | null | undefined
		readonly onCancelDeny: Msg
		readonly showSenderNames?: boolean | undefined
		/** Fully wired composer. */
		readonly composer?: View.Children<Msg, never> | undefined
		readonly queuedMessages?: ReadonlyArray<MobileQueuedMessage> | undefined
		readonly onQueuedSendNow?: ((id: string) => Msg) | undefined
		readonly onQueuedRemove?: ((id: string) => Msg) | undefined
		/** Interleaved artifact controller slots (trigger in the header, sheet at root). */
		readonly artifactTrigger?: View.Children<Msg, never> | undefined
		readonly artifactSheet?: View.Children<Msg, never> | undefined
	},
) => {
	const { sessionHostName, workingDir, queuedMessages, onQueuedSendNow, onQueuedRemove } = input
	const breadcrumbDetails: MobileBreadcrumbDetail[] = []
	if (sessionHostName) {
		breadcrumbDetails.push({ label: 'Host', value: sessionHostName })
	}
	if (workingDir) {
		breadcrumbDetails.push({ label: 'Directory', value: workingDir, mono: true })
	}
	const composer = input.composer ?? []
	const artifactSheet = input.artifactSheet ?? []
	const onOpenFile = input.onOpenFile

	return MobileAppLayout(h, {
		slots: {
			children: [
				MobileBreadcrumb(h, {
					key: input.sessionId,
					props: {
						title: input.sessionTitle,
						isHostOffline: input.isSessionHostOffline ?? false,
						details: breadcrumbDetails,
						showBackButton: true,
						hasRightElement: input.artifactTrigger !== undefined,
					},
					onEmit: { RequestedBack: () => input.onBack },
					slots: { rightElement: input.artifactTrigger ?? [] },
				}),
				MobileSessionStream(h, {
					key: 'stream',
					props: {
						events: input.events,
						toolResultsByKey: input.toolResultsByKey,
						compactionSummaries: input.compactionSummaries,
						workingDir,
						fileSnapshots: input.fileSnapshots,
						canOpenFile: onOpenFile !== undefined,
						approvalActionsHidden: input.approvalActionsHidden ?? false,
						approvingApprovalId: input.approvingApprovalId,
						denyingApprovalId: input.denyingApprovalId,
						showSenderNames: input.showSenderNames ?? false,
					},
					onEmit: {
						RequestedOpenFile: ({ filePath }) => onOpenFile?.(filePath),
						RequestedApprove: ({ approvalId }) => input.onApprove(approvalId),
						RequestedDeny: ({ approvalId }) => input.onDeny(approvalId),
						RequestedApproveWithSuggestions: ({ approvalId, applied }) =>
							input.onApproveWithSuggestions(approvalId, applied),
						RequestedCancelDeny: () => input.onCancelDeny,
					},
				}),
				queuedMessages &&
					queuedMessages.length > 0 &&
					MobileQueuedMessages(h, {
						key: 'queued',
						props: {
							messages: queuedMessages,
							canSendNow: onQueuedSendNow !== undefined,
							canRemove: onQueuedRemove !== undefined,
						},
						onEmit: {
							RequestedSendNow: ({ id }) => onQueuedSendNow?.(id),
							RequestedRemove: ({ id }) => onQueuedRemove?.(id),
						},
					}),
				...composer,
				...artifactSheet,
			],
		},
	})
}
