import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { AgentEventGroup, ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { heldStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { elementScroll, observeElementOffset, observeElementRect, Virtualizer } from '@tanstack/virtual-core'
import { Effect, Queue, Schema, Stream } from 'effect'

import { latestGitPushEventId } from '@/components/github/push-detection'
import {
	type PushCardDiffReview,
	WiredGitHubPushAttention,
	WiredGitHubPushCard,
	WiredGitHubPushCardForEvent,
} from '@/components/github/WiredGitHubPushCard.ui'
import { NEXT_STEP_INDICATOR_CLEARANCE_PX } from '@/components/NextStepIndicator.ui'
import type { SessionDetailContextValue } from '@/components/session-detail/SessionDetailProvider.ui'
import { useExpansionStore } from '@/hooks/stores/expansionStore'
import { useFocusStore } from '@/hooks/stores/focusStore'
import {
	type AutoScrollState,
	initAutoScroll,
	runAutoScrollStep,
	stepAutoScroll,
} from '@/hooks/useAutoScrollOnNewEvents.ui'
import { recordSendScrollDiagnostic } from '@/lib/send-scroll-diagnostics'
import { compactedHistoryId, getCompactedHistory, revealedHistoryStart } from '@/utils/compacted-history'
import { getLatestRealRootUserMessage } from '@/utils/current-turn'

import { CompactedHistoryRow } from './CompactedHistoryRow.ui'
import { shouldPinLatestUserMessage } from './stickyUserMessage'
import { StreamingRowsContainer } from './StreamingRowsContainer.ui'
import { WiredAgentGroupEventRow } from './WiredAgentGroupEventRow.ui'
import { WiredConversationEventRow } from './WiredConversationEventRow.ui'
import { type WorkingBlock, WorkingBlockRow } from './WorkingBlockRow.ui'

export type VirtualStreamItem =
	| {
			type: 'root'
			event: ConversationEvent
			group: AgentEventGroup
			parentToolId?: string
			parentBlockId?: string
			nestingDepth: number
			parentCompactionId?: string
	  }
	| {
			type: 'event'
			event: ConversationEvent
			parentToolId?: string
			parentBlockId?: string
			nestingDepth: number
			parentCompactionId?: string
	  }
	| { type: 'workblock'; block: WorkingBlock; isExpanded: boolean; isTail: boolean; parentCompactionId?: string }
	| { type: 'compacted'; id: string; eventCount: number; revealedCount: number; isExpanded: boolean }

export interface VisibleNavigationItem {
	id: string
	type: 'event' | 'agentgroup' | 'subevent' | 'workblock' | 'compacted'
	toolId?: string
	parentToolId?: string
	parentBlockId?: string
	/** Set on rows revealed inside an expanded compacted history. */
	parentCompactionId?: string
}

/** Root events that read as "work": thinking and tool calls (including agent launches). */
export function isWorkEvent(event: ConversationEvent): boolean {
	return (
		event.eventType === 'thinking' ||
		event.eventType === 'tool_call' ||
		(event.eventType === 'message' && event.role === 'assistant' && !!event.content?.startsWith('<thinking>'))
	)
}

export function buildWorkingBlock(
	runEvents: ConversationEvent[],
	agentGroups: Map<string, AgentEventGroup>,
): WorkingBlock {
	const first = runEvents[0]
	const last = runEvents[runEvents.length - 1]
	if (first === undefined || last === undefined) {
		throw new Error('buildWorkingBlock requires at least one event')
	}
	const firstMs = first.createdAt ? new Date(first.createdAt).getTime() : Number.NaN
	const lastMs = last.createdAt ? new Date(last.createdAt).getTime() : Number.NaN
	const toolCalls = runEvents.filter((e) => e.eventType === 'tool_call')
	let hasPendingApproval = runEvents.some((e) => e.approvalStatus === 'pending')
	const agentLines = runEvents.flatMap((event) => {
		const group = event.toolId ? agentGroups.get(event.toolId) : undefined
		if (!group) return []
		if (group.hasPendingApproval) hasPendingApproval = true
		let name = event.toolName || 'Agent'
		let description = ''
		try {
			const agentInput = JSON.parse(event.toolInputJson || '{}')
			name = agentInput.subagent_type || name
			description = agentInput.description || ''
		} catch {
			// Ignore parse errors
		}
		return [
			{
				eventId: event.id,
				name,
				description,
				isCompleted: !!event.isCompleted,
				hasPendingApproval: group.hasPendingApproval,
			},
		]
	})
	return {
		id: `work-${first.id}`,
		events: runEvents,
		toolCallCount: toolCalls.length,
		durationMs: Number.isFinite(firstMs) && Number.isFinite(lastMs) ? Math.max(0, lastMs - firstMs) : 0,
		latestToolCall: toolCalls[toolCalls.length - 1] ?? null,
		agentLines,
		hasPendingApproval,
	}
}

export type VisibleEventIndex = Map<string, number>

/** The focus/navigation id of a virtual row: the event id, or the block/fold id for synthetic rows. */
export function virtualItemId(item: VirtualStreamItem): string {
	if (item.type === 'workblock') return item.block.id
	if (item.type === 'compacted') return item.id
	return item.event.id
}

type SessionDetail = SessionDetailContextValue

interface Ref<T> {
	current: T
}

// How near the bottom (in pixels) counts as "at the bottom": `useIsAtBottom(parentRef, 200)`.
const AT_BOTTOM_THRESHOLD_PX = 200

// What the four expansion sets of the store held. A new object means one of them changed, as the `useMemo` of the
// hook-based version did with `expansionEpoch`.
export interface ExpansionSnapshot {
	readonly expandedAgents: ReadonlySet<string>
	readonly expandedWorkBlocks: ReadonlySet<string>
	readonly expandedCompactions: ReadonlySet<string>
	readonly compactionRevealCounts: ReadonlyMap<string, number>
}

const expansionOf = (state: ExpansionSnapshot): ExpansionSnapshot => ({
	expandedAgents: state.expandedAgents,
	expandedWorkBlocks: state.expandedWorkBlocks,
	expandedCompactions: state.expandedCompactions,
	compactionRevealCounts: state.compactionRevealCounts,
})

const sameExpansion = (left: ExpansionSnapshot, right: ExpansionSnapshot) =>
	left.expandedAgents === right.expandedAgents &&
	left.expandedWorkBlocks === right.expandedWorkBlocks &&
	left.expandedCompactions === right.expandedCompactions &&
	left.compactionRevealCounts === right.compactionRevealCounts

// The pinned overlay: which rows are pinned over the top of the stream.
export const Sticky = Schema.Struct({
	userEventId: Schema.NullOr(Schema.String),
	blockId: Schema.NullOr(Schema.String),
	agentEventId: Schema.NullOr(Schema.String),
	agentInBlock: Schema.Boolean,
})

export type Sticky = typeof Sticky.Type

export const NO_STICKY: Sticky = { userEventId: null, blockId: null, agentEventId: null, agentInBlock: false }

const sameSticky = (left: Sticky, right: Sticky) =>
	left.userEventId === right.userEventId &&
	left.blockId === right.blockId &&
	left.agentEventId === right.agentEventId &&
	left.agentInBlock === right.agentInBlock

// A row the virtualizer draws, with the item it stood for when the virtualizer measured it. Carrying the item keeps a
// snapshot whole while the list changes under it: the rows are drawn from it, never looked up by index afterwards.
interface VirtualRow {
	readonly index: number
	readonly key: string
	readonly start: number
	readonly item: VirtualStreamItem
}

interface VirtualSnapshot {
	readonly rows: ReadonlyArray<VirtualRow>
	readonly totalSize: number
}

const EMPTY_SNAPSHOT: VirtualSnapshot = { rows: [], totalSize: 0 }

const sameSnapshot = (left: VirtualSnapshot, right: VirtualSnapshot) =>
	left.totalSize === right.totalSize &&
	left.rows.length === right.rows.length &&
	left.rows.every((row, position) => {
		const other = right.rows[position]
		return (
			other !== undefined &&
			row.index === other.index &&
			row.key === other.key &&
			row.start === other.start &&
			row.item === other.item
		)
	})

// The refs of the hook-based version, kept in the Model: they are read and written by mounts and by Commands, never drawn.
interface StreamRefs {
	// `parentRef`: the scroll container.
	readonly parent: Ref<HTMLDivElement | null>
	// `useIsAtBottom`'s ref.
	readonly isAtBottom: Ref<boolean>
	// Set while streaming rows are mounted: `StreamingRowsContainer` writes it, the tail-follow reads it.
	readonly streamingRowsActive: Ref<boolean>
	// Set on a pinned-prompt click so the pin stays hidden while the source row shows at the top.
	readonly suppressedPinnedUser: Ref<{ id: string; scrollTop: number | null } | null>
	// The rendered overlay pieces, whose heights offset the activation thresholds of the headers stacked under them.
	readonly pinnedUserRow: Ref<HTMLElement | null>
	readonly pinnedBlock: Ref<HTMLElement | null>
	// Rows mounted before the first two frames wait here, so the estimated rows paint once before real heights trigger layout.
	readonly measurement: { deferring: boolean; readonly pending: Set<Element> }
}

const makeRefs = (): StreamRefs => ({
	parent: { current: null },
	isAtBottom: { current: true },
	streamingRowsActive: { current: false },
	suppressedPinnedUser: { current: null },
	pinnedUserRow: { current: null },
	pinnedBlock: { current: null },
	measurement: { deferring: true, pending: new Set<Element>() },
})

// Everything the rows derive from the conversation and the expansion sets.
interface StreamDerived {
	readonly virtualItems: VirtualStreamItem[]
	readonly visibleEventIndex: VisibleEventIndex
	readonly visibleNavigationItems: VisibleNavigationItem[]
}

// What the rows derive from the root events alone.
interface RootDerived {
	readonly firstUserMessageId: string | null
	readonly latestUserMessage: ConversationEvent | undefined
	readonly latestPush: { readonly eventId: string; readonly toolId: string } | null
}

// `useMemo`: the last result is kept while every argument is the same object. A pure cache, so no copy of any state.
const memoLast = <Args extends ReadonlyArray<unknown>, A>(compute: (...args: Args) => A): ((...args: Args) => A) => {
	let last: { readonly args: Args; readonly value: A } | undefined
	return (...args) => {
		if (last !== undefined && last.args.every((arg, position) => Object.is(arg, args[position]))) {
			return last.value
		}
		const value = compute(...args)
		last = { args, value }
		return value
	}
}

const buildVirtualItems = (
	rootEvents: ConversationEvent[],
	agentGroups: Map<string, AgentEventGroup>,
	expansion: ExpansionSnapshot,
): VirtualStreamItem[] => {
	const { expandedAgents, expandedWorkBlocks, expandedCompactions, compactionRevealCounts } = expansion
	const items: VirtualStreamItem[] = []
	const pushEvent = (
		event: ConversationEvent,
		parentBlockId?: string,
		parentToolId?: string,
		nestingDepth = 0,
		parentCompactionId?: string,
	) => {
		const group = event.toolId ? agentGroups.get(event.toolId) : undefined
		if (group) {
			items.push({
				type: 'root',
				event,
				group,
				parentToolId,
				parentBlockId,
				nestingDepth,
				parentCompactionId,
			})
			if (event.toolId && expandedAgents.has(event.toolId)) {
				for (const subEvent of group.subAgentEvents) {
					if (subEvent.eventType !== 'tool_result') {
						pushEvent(subEvent, parentBlockId, event.toolId, nestingDepth + 1, parentCompactionId)
					}
				}
			}
			return
		}
		items.push({ type: 'event', event, parentToolId, parentBlockId, nestingDepth, parentCompactionId })
	}

	// Contiguous runs of 2 or more work events (thinking/tool calls) collapse into a "working" block; a block with a
	// pending approval is forced open so the approval UI stays reachable.
	const pushRange = (start: number, end: number, parentCompactionId?: string) => {
		let i = start
		while (i < end) {
			const event = rootEvents[i]
			if (event === undefined) {
				break
			}
			if (isWorkEvent(event)) {
				let runEnd = i
				while (runEnd < end) {
					const candidate = rootEvents[runEnd]
					if (candidate === undefined || !isWorkEvent(candidate)) {
						break
					}
					runEnd++
				}
				const runEvents = rootEvents.slice(i, runEnd)
				if (runEvents.length >= 2) {
					const block = buildWorkingBlock(runEvents, agentGroups)
					const isExpanded = block.hasPendingApproval || expandedWorkBlocks.has(block.id)
					items.push({
						type: 'workblock',
						block,
						isExpanded,
						isTail: runEnd === rootEvents.length,
						parentCompactionId,
					})
					if (isExpanded) {
						for (const runEvent of runEvents) {
							pushEvent(runEvent, block.id, undefined, 0, parentCompactionId)
						}
					}
					i = runEnd
					continue
				}
			}
			pushEvent(event, undefined, undefined, 0, parentCompactionId)
			i++
		}
	}

	// Everything the latest compaction summarized away folds behind one header. Expanding reveals the newest page of it
	// ahead of the boundary; older events stay truncated at the top until the reader asks for more.
	const compacted = getCompactedHistory(rootEvents)
	if (compacted) {
		const id = compactedHistoryId(compacted.boundaryEventId)
		const isExpanded = expandedCompactions.has(id)
		const revealStart = isExpanded
			? revealedHistoryStart(compacted, compactionRevealCounts.get(id))
			: compacted.foldedCount
		items.push({
			type: 'compacted',
			id,
			eventCount: compacted.foldedCount,
			revealedCount: compacted.foldedCount - revealStart,
			isExpanded,
		})
		if (isExpanded) {
			pushRange(revealStart, compacted.foldedCount, id)
		}
		pushRange(compacted.foldedCount, rootEvents.length)
	} else {
		pushRange(0, rootEvents.length)
	}
	return items
}

const navigationItemOf = (item: VirtualStreamItem): VisibleNavigationItem => {
	if (item.type === 'workblock') {
		return { id: item.block.id, type: 'workblock', parentCompactionId: item.parentCompactionId }
	}
	if (item.type === 'compacted') {
		return { id: item.id, type: 'compacted' }
	}
	if (item.type === 'root') {
		return {
			id: item.event.id,
			type: 'agentgroup',
			toolId: item.event.toolId,
			parentToolId: item.parentToolId,
			parentBlockId: item.parentBlockId,
			parentCompactionId: item.parentCompactionId,
		}
	}
	return {
		id: item.event.id,
		type: item.parentToolId ? 'subevent' : 'event',
		toolId: item.event.toolId,
		parentToolId: item.parentToolId,
		parentBlockId: item.parentBlockId,
		parentCompactionId: item.parentCompactionId,
	}
}

export const streamDerivedOf = memoLast(
	(
		rootEvents: ConversationEvent[],
		agentGroups: Map<string, AgentEventGroup>,
		expansion: ExpansionSnapshot,
	): StreamDerived => {
		const virtualItems = buildVirtualItems(rootEvents, agentGroups, expansion)
		const visibleEventIndex: VisibleEventIndex = new Map<string, number>()
		virtualItems.forEach((item, itemIndex) => {
			visibleEventIndex.set(virtualItemId(item), itemIndex)
		})
		return { virtualItems, visibleEventIndex, visibleNavigationItems: virtualItems.map(navigationItemOf) }
	},
)

const rootDerivedOf = memoLast((rootEvents: ConversationEvent[]): RootDerived => {
	// The first user message: forking from it is not allowed (nothing before it to fork from).
	const firstUserMessageId = rootEvents.find((e) => e.role === 'user' && e.eventType === 'message')?.id ?? null
	// Only the session's most recent completed push carries the GitHub card, so five pushes show one.
	const eventId = latestGitPushEventId(rootEvents)
	const toolId = eventId ? rootEvents.find((e) => e.id === eventId)?.toolId : undefined
	return {
		firstUserMessageId,
		latestUserMessage: getLatestRealRootUserMessage(rootEvents),
		latestPush: eventId && toolId ? { eventId, toolId } : null,
	}
})

const derivedOf = (sessionDetail: SessionDetail, expansion: ExpansionSnapshot) =>
	streamDerivedOf(sessionDetail.conversation.rootEvents, sessionDetail.conversation.agentGroups, expansion)

// The agents that have a pending approval and are folded: they are opened, and kept open.
const foldedAgentsWithPendingApprovals = (sessionDetail: SessionDetail, expansion: ExpansionSnapshot): string[] => {
	const { hasSubAgents, agentGroups } = sessionDetail.conversation
	const agentIds: string[] = []
	if (!hasSubAgents) {
		return agentIds
	}
	agentGroups.forEach((group, agentId) => {
		if (group.hasPendingApproval && !expansion.expandedAgents.has(agentId)) {
			agentIds.push(agentId)
		}
	})
	return agentIds
}

// `syncSticky`'s body. When the row at the top of the viewport belongs to an expanded working block and/or an expanded
// agent group whose header has scrolled off, copies of those headers are pinned over the stream so they can be collapsed
// without scrolling back up. (Rows are transform-positioned by the virtualizer, so CSS sticky cannot work.) An agent group
// nested inside a block stacks under the block header with the same nested indent as the in-stream rows.
export interface StickyContext {
	readonly el: HTMLElement
	readonly virtualizer: Pick<Virtualizer<HTMLDivElement, Element>, 'getOffsetForIndex' | 'getVirtualItems'>
	readonly virtualItems: ReadonlyArray<VirtualStreamItem>
	readonly visibleEventIndex: VisibleEventIndex
	readonly latestUserMessage: ConversationEvent | undefined
	readonly expandedAgents: ReadonlySet<string>
	readonly agentGroups: ReadonlyMap<string, AgentEventGroup>
	readonly suppressedPinnedUser: StreamRefs['suppressedPinnedUser']
	readonly pinnedUserRow: StreamRefs['pinnedUserRow']
	readonly pinnedBlock: StreamRefs['pinnedBlock']
}

export const stickyOf = (context: StickyContext): Sticky => {
	const { el, virtualizer, virtualItems, visibleEventIndex, latestUserMessage, expandedAgents, agentGroups } = context
	let userEventId: string | null = null
	let blockId: string | null = null
	let agentEventId: string | null = null
	let agentInBlock = false
	if (el.scrollTop > 0) {
		const scrollTop = el.scrollTop
		if (latestUserMessage) {
			const userIndex = visibleEventIndex.get(latestUserMessage.id)
			const [userOffset] = userIndex == null ? [] : (virtualizer.getOffsetForIndex(userIndex, 'start') ?? [])
			const userRow =
				userIndex == null ? undefined : virtualizer.getVirtualItems().find((row) => row.index === userIndex)
			if (
				shouldPinLatestUserMessage({
					rowStart: userOffset,
					rowEnd: userRow?.end,
					scrollTop,
				})
			) {
				const suppressed = context.suppressedPinnedUser.current
				if (suppressed?.id === latestUserMessage.id) {
					suppressed.scrollTop =
						suppressed.scrollTop == null ? scrollTop : Math.min(suppressed.scrollTop, scrollTop)
					if (scrollTop > suppressed.scrollTop + 1) {
						context.suppressedPinnedUser.current = null
						userEventId = latestUserMessage.id
					}
				} else {
					context.suppressedPinnedUser.current = null
					userEventId = latestUserMessage.id
				}
			} else if (context.suppressedPinnedUser.current?.id === latestUserMessage.id) {
				context.suppressedPinnedUser.current = null
			}
		}
		// Freshly pinned overlay pieces measure 0 until they render; the re-sync that follows their registration runs
		// with real heights.
		const blockThreshold = scrollTop + (userEventId ? (context.pinnedUserRow.current?.offsetHeight ?? 0) : 0)
		for (const row of virtualizer.getVirtualItems()) {
			if (row.end <= blockThreshold) {
				continue
			}
			const item = virtualItems[row.index]
			if (!item) {
				break
			}
			if (item.type === 'workblock') {
				if (item.isExpanded && row.start < blockThreshold) {
					blockId = item.block.id
				}
			} else if (item.type !== 'compacted') {
				blockId = item.parentBlockId ?? null
			}
			break
		}
		const agentThreshold = blockThreshold + (blockId ? (context.pinnedBlock.current?.offsetHeight ?? 0) : 0)
		for (const row of virtualizer.getVirtualItems()) {
			if (row.end <= agentThreshold) {
				continue
			}
			const item = virtualItems[row.index]
			if (!item) {
				break
			}
			if (item.type === 'root') {
				// The agent header itself is partially scrolled behind the overlay while expanded.
				if (row.start < agentThreshold && item.event.toolId && expandedAgents.has(item.event.toolId)) {
					agentEventId = item.event.id
					agentInBlock = !!item.parentBlockId
				}
			} else if (item.type === 'event' && item.parentToolId) {
				// A sub-agent row is at the overlay edge: pin its parent agent header.
				const group = agentGroups.get(item.parentToolId)
				if (group) {
					agentEventId = group.parentAgent.id
					agentInBlock = !!item.parentBlockId
				}
			}
			break
		}
	}
	return { userEventId, blockId, agentEventId, agentInBlock }
}

export const WiredConversationStreamProps = Schema.Struct({
	// `useSessionDetail()`, read by the caller from the session page's provider. The stream fills the refs in it
	// (`virtualizerRef`, `virtualItemsRef`, `scrollContainerRef`, `visibleEventIndexRef`, `visibleItemCountRef`, `visibleItemsRef`).
	sessionDetail: opaque<SessionDetail>(),
	// `useOptionalSessionDiff()`, which the GitHub push card reads when it opens the GitHub tab.
	taskDiffReview: opaque<PushCardDiffReview | null>(),
})

const WiredConversationStreamMessage = UiSchema.TaggedEnum({
	ChangedExpansion: { expansion: opaque<ExpansionSnapshot>() },
	ChangedVirtualRows: { snapshot: opaque<VirtualSnapshot>() },
	ChangedSticky: { sticky: Sticky },
	CompletedRegisterPinnedNode: {},
	ClickedPinnedUserMessage: {},
	CompletedPinUserMessage: {},
	FoundPendingApprovalAgents: { agentIds: Schema.Array(Schema.String) },
	RequestedReanchorStreamingRows: {},
	RequestedOpenArtifactStreamingRows: { artifactId: Schema.String },
})

type StreamMessage = typeof WiredConversationStreamMessage.Type

const nextFrame = Effect.callback<void>((resume) => {
	const frame = requestAnimationFrame(() => resume(Effect.void))
	return Effect.sync(() => cancelAnimationFrame(frame))
})

// `handlePinnedUserMessageClick` after the pin is cleared: scroll the source row to the top and focus it, then clear the
// pin again one frame later (the scroll may have pinned it once more).
const PinUserMessage = Command.make(
	'app/conversation-stream/PinUserMessage',
	{
		args: {
			userEventId: Schema.String,
			index: Schema.Number,
			virtualizerRef: opaque<Ref<Virtualizer<HTMLDivElement, Element> | null>>(),
			refs: opaque<StreamRefs>(),
		},
	},
	({ userEventId, index, virtualizerRef, refs }) =>
		Effect.sync(() => {
			refs.suppressedPinnedUser.current = { id: userEventId, scrollTop: null }
			virtualizerRef.current?.scrollToIndex(index, { align: 'start' })
			useFocusStore.getState().setFocusedEventId(userEventId, 'mouse')
		}).pipe(Effect.andThen(nextFrame), Effect.as(WiredConversationStreamMessage.CompletedPinUserMessage())),
)

const ExpandPendingAgents = Command.make(
	'app/conversation-stream/ExpandPendingAgents',
	{ args: { agentIds: Schema.Array(Schema.String) } },
	({ agentIds }) =>
		Effect.sync(() => {
			for (const agentId of agentIds) {
				useExpansionStore.getState().expand(agentId)
			}
		}).pipe(Effect.as(Component.noop)),
)

// `onStreamingRowsSettled`: the last streaming row handed off while pinned to the bottom.
const ReanchorToBottom = Command.make(
	'app/conversation-stream/ReanchorToBottom',
	{ args: { jumpToBottom: opaque<() => void>() } },
	({ jumpToBottom }) => Effect.sync(jumpToBottom).pipe(Effect.as(Component.noop)),
)

const OpenArtifact = Command.make(
	'app/conversation-stream/OpenArtifact',
	{ args: { handleArtifactClick: opaque<(artifactId: string) => void>(), artifactId: Schema.String } },
	({ handleArtifactClick, artifactId }) =>
		Effect.sync(() => handleArtifactClick(artifactId)).pipe(Effect.as(Component.noop)),
)

// What the scroll container's mount follows: one set of args, published on every render that changes any of them.
interface ScrollInputs {
	readonly sessionDetail: SessionDetail
	readonly refs: StreamRefs
	readonly derived: StreamDerived
	readonly root: RootDerived
	readonly expansion: ExpansionSnapshot
	readonly paddingEnd: number
	readonly sticky: Sticky
	readonly pinnedEpoch: number
}

// The scroll container's whole imperative side, in the order the hook-based version ran it: the virtualizer (`useVirtualizer`
// and the refs it filled), the at-bottom tracking (`useIsAtBottom`), the resize pin, the two-frame deferrals, the sticky sync
// (scroll and every change of the items or the pin), the re-anchor after a collapse and the tail-follow
// (`useAutoScrollOnNewEvents`). It runs on one element, so it is one mount.
const makeScrollController = (node: HTMLDivElement, emit: (message: StreamMessage) => void) => {
	let latest: ScrollInputs | undefined
	let instance: Virtualizer<HTMLDivElement, Element> | undefined
	let stopVirtualizer: (() => void) | undefined
	let lastSnapshot: VirtualSnapshot | undefined
	let autoScroll: AutoScrollState | undefined
	let syncEnabled = false
	let firstFrame = 0
	let secondFrame = 0
	let resizeFrame: number | null = null
	let jumpObserver: ResizeObserver | undefined
	let atBottomObserver: ResizeObserver | undefined

	const emitRows = (virtualizer: Virtualizer<HTMLDivElement, Element>, inputs: ScrollInputs) => {
		const rows = virtualizer.getVirtualItems().flatMap((row): VirtualRow[] => {
			const item = inputs.derived.virtualItems[row.index]
			return item ? [{ index: row.index, key: String(row.key), start: row.start, item }] : []
		})
		const snapshot: VirtualSnapshot = { rows, totalSize: virtualizer.getTotalSize() }
		if (lastSnapshot === undefined || !sameSnapshot(lastSnapshot, snapshot)) {
			lastSnapshot = snapshot
			emit(WiredConversationStreamMessage.ChangedVirtualRows({ snapshot }))
		}
	}

	const optionsOf = (inputs: ScrollInputs) => ({
		count: inputs.derived.virtualItems.length,
		getScrollElement: () => node,
		estimateSize: () => 100, // Median row height (~101px) - mean (320px) felt choppy
		// Adds trailing clearance so the floating NextStepIndicator does not cover the bottom-most conversation row when
		// scrolled to the tail of the stream.
		paddingEnd: inputs.paddingEnd,
		getItemKey: (index: number) => {
			const item = inputs.derived.virtualItems[index]
			if (!item) {
				return index
			}
			return virtualItemId(item)
		},
		// Small overscan: rows are heavy (markdown + shiki + per-row live queries), and 20 meant ~40 invisible rows paying
		// full mount cost on session entry. Measured heights are cached per event id, so j/k re-visits stay cheap.
		overscan: 3,
		scrollToFn: elementScroll,
		observeElementRect,
		observeElementOffset,
		onChange: (changed: Virtualizer<HTMLDivElement, Element>) => {
			if (latest !== undefined) {
				emitRows(changed, latest)
			}
		},
	})

	const syncSticky = () => {
		if (!syncEnabled || latest === undefined || instance === undefined) {
			return
		}
		const sticky = stickyOf({
			el: node,
			virtualizer: instance,
			virtualItems: latest.derived.virtualItems,
			visibleEventIndex: latest.derived.visibleEventIndex,
			latestUserMessage: latest.root.latestUserMessage,
			expandedAgents: latest.expansion.expandedAgents,
			agentGroups: latest.sessionDetail.conversation.agentGroups,
			suppressedPinnedUser: latest.refs.suppressedPinnedUser,
			pinnedUserRow: latest.refs.pinnedUserRow,
			pinnedBlock: latest.refs.pinnedBlock,
		})
		if (!sameSticky(sticky, latest.sticky)) {
			emit(WiredConversationStreamMessage.ChangedSticky({ sticky }))
		}
	}

	const updateAtBottom = () => {
		if (latest !== undefined) {
			latest.refs.isAtBottom.current =
				node.scrollHeight - node.scrollTop - node.clientHeight < AT_BOTTOM_THRESHOLD_PX
		}
	}

	const onScroll = () => {
		updateAtBottom()
		syncSticky()
	}

	// While streaming rows are mounted, their resize pin owns tail-follow; jumpToBottom's scrollToIndex + rAF retries chase
	// a target that moves every reveal tick and never settle. A single scrollTop write per append is enough until the
	// stream hands off.
	const followTail = () => {
		if (latest === undefined) {
			return
		}
		if (latest.refs.streamingRowsActive.current) {
			node.scrollTop = node.scrollHeight
			return
		}
		latest.sessionDetail.jumpToBottom()
	}

	const create = (inputs: ScrollInputs) => {
		const { refs, sessionDetail } = inputs
		const virtualizer = new Virtualizer<HTMLDivElement, Element>(optionsOf(inputs))
		instance = virtualizer
		stopVirtualizer = virtualizer._didMount()
		// Forward the scroll container element to the route so hooks at that level can read viewport geometry without DOM
		// querying.
		refs.parent.current = node
		sessionDetail.scrollContainerRef.current = node
		sessionDetail.virtualizerRef.current = virtualizer

		// Keep the conversation pinned to the bottom when the scroll viewport itself changes size (terminal open/close/
		// drag-resize, QueuedMessagesPane appearing, ContinueSessionInput line growth, sidebar resize). isAtBottom is
		// updated by the observer below, which was made second, so reading it here gives the pre-resize at-bottom value.
		jumpObserver = new ResizeObserver(() => {
			if (latest === undefined) {
				return
			}
			recordSendScrollDiagnostic('conversation_resize_observed', {
				isAtBottom: latest.refs.isAtBottom.current,
				jumpAlreadyScheduled: resizeFrame !== null,
			})
			if (!latest.refs.isAtBottom.current) {
				return
			}
			if (resizeFrame !== null) {
				cancelAnimationFrame(resizeFrame)
			}
			resizeFrame = requestAnimationFrame(() => {
				resizeFrame = null
				recordSendScrollDiagnostic('conversation_resize_jump_requested')
				latest?.sessionDetail.jumpToBottom()
			})
		})
		jumpObserver.observe(node)

		atBottomObserver = new ResizeObserver(updateAtBottom)
		atBottomObserver.observe(node)
		node.addEventListener('scroll', onScroll, { passive: true })

		// Let the estimated rows paint once before their real heights trigger layout; the sticky overlays are not needed
		// until after the initial conversation frame.
		firstFrame = requestAnimationFrame(() => {
			secondFrame = requestAnimationFrame(() => {
				refs.measurement.deferring = false
				for (const element of refs.measurement.pending) {
					if (element.isConnected) {
						virtualizer.measureElement(element)
					}
				}
				refs.measurement.pending.clear()
				syncEnabled = true
				syncSticky()
			})
		})
		return virtualizer
	}

	// Re-anchor after collapsing a group whose header has scrolled off (e.g. via its sticky copy): the removed rows leave
	// scrollTop pointing past the new content height, and the browser clamps it to the bottom of the stream. Instead, pin
	// the collapsed header to the top of the viewport and focus it.
	const reanchor = (
		virtualizer: Virtualizer<HTMLDivElement, Element>,
		previous: ScrollInputs,
		inputs: ScrollInputs,
	) => {
		if (
			previous.expansion.expandedAgents === inputs.expansion.expandedAgents &&
			previous.expansion.expandedWorkBlocks === inputs.expansion.expandedWorkBlocks
		) {
			return
		}
		const collapsedIds: string[] = []
		for (const toolId of previous.expansion.expandedAgents) {
			if (!inputs.expansion.expandedAgents.has(toolId)) {
				const group = inputs.sessionDetail.conversation.agentGroups.get(toolId)
				if (group) {
					collapsedIds.push(group.parentAgent.id)
				}
			}
		}
		for (const blockId of previous.expansion.expandedWorkBlocks) {
			if (!inputs.expansion.expandedWorkBlocks.has(blockId)) {
				collapsedIds.push(blockId)
			}
		}
		if (collapsedIds.length !== 1) {
			return
		}
		const headerId = collapsedIds[0]
		if (headerId === undefined) {
			return
		}
		const index = inputs.derived.visibleEventIndex.get(headerId)
		if (index == null) {
			return
		}
		const [headerOffset] = virtualizer.getOffsetForIndex(index, 'start') ?? []
		// Only act when the header sits above the viewport: an in-view header collapses in place and needs no correction.
		if (headerOffset == null || headerOffset >= node.scrollTop) {
			return
		}
		virtualizer.scrollToIndex(index, { align: 'start' })
		useFocusStore.getState().setFocusedEventId(headerId, 'mouse')
	}

	// `useAutoScrollOnNewEvents`: when the visible item count grows (new root event OR new sub-agent row streamed under an
	// expanded agent group) and the user is within threshold of the bottom, snap to the new tail. Expanding a working block
	// or agent group also grows the item count, so a change of the expansion sets resets the baseline instead: expansion-
	// driven growth must not yank scroll or keyboard focus to the last row.
	const autoScrollStepOf = (inputs: ScrollInputs) => {
		const itemCount = inputs.derived.virtualItems.length
		if (autoScroll === undefined) {
			autoScroll = initAutoScroll(itemCount, inputs.expansion)
			return null
		}
		if (autoScroll.itemCount === itemCount && autoScroll.growthBaselineKey === inputs.expansion) {
			return null
		}
		const step = stepAutoScroll(autoScroll, {
			itemCount,
			growthBaselineKey: inputs.expansion,
			isAtBottom: inputs.refs.isAtBottom.current,
		})
		autoScroll = step.state
		return step
	}

	// The render of the hook-based version, as far as it touched the virtualizer and the refs, then its layout effects.
	const apply = (inputs: ScrollInputs) => {
		const previous = latest
		latest = inputs
		const virtualizer = instance ?? create(inputs)
		if (previous !== undefined) {
			virtualizer.setOptions(optionsOf(inputs))
		}
		virtualizer._willUpdate()

		// Populate refs for external hook consumption (virtualizer holds an imperative scroll API).
		const { sessionDetail, derived } = inputs
		sessionDetail.virtualItemsRef.current = derived.virtualItems
		sessionDetail.visibleEventIndexRef.current = derived.visibleEventIndex
		sessionDetail.visibleItemCountRef.current = derived.virtualItems.length
		sessionDetail.visibleItemsRef.current = derived.visibleNavigationItems
		emitRows(virtualizer, inputs)

		// Re-evaluate when the item list changes (expand/collapse, streamed events), and when the pin itself changes so
		// just-mounted overlay pieces contribute their measured heights to the thresholds. The sticky state bails on
		// equality, so this converges instead of looping.
		if (
			previous === undefined ||
			previous.derived !== inputs.derived ||
			previous.pinnedEpoch !== inputs.pinnedEpoch ||
			!sameSticky(previous.sticky, inputs.sticky)
		) {
			syncSticky()
		}
		if (previous !== undefined) {
			reanchor(virtualizer, previous, inputs)
		}
		return autoScrollStepOf(inputs)
	}

	const stop = () => {
		cancelAnimationFrame(firstFrame)
		cancelAnimationFrame(secondFrame)
		if (resizeFrame !== null) {
			cancelAnimationFrame(resizeFrame)
		}
		jumpObserver?.disconnect()
		atBottomObserver?.disconnect()
		node.removeEventListener('scroll', onScroll)
		stopVirtualizer?.()
		if (latest !== undefined) {
			const { refs, sessionDetail } = latest
			refs.measurement.pending.clear()
			if (refs.parent.current === node) {
				refs.parent.current = null
			}
			if (sessionDetail.scrollContainerRef.current === node) {
				sessionDetail.scrollContainerRef.current = null
			}
			if (sessionDetail.virtualizerRef.current === instance) {
				sessionDetail.virtualizerRef.current = null
			}
		}
	}

	return { apply, followTail, stop }
}

const ConversationScroll = Mount.makeStream(
	'app/conversation-stream/ConversationScroll',
	{
		args: {
			sessionDetail: opaque<SessionDetail>(),
			refs: opaque<StreamRefs>(),
			derived: opaque<StreamDerived>(),
			root: opaque<RootDerived>(),
			expansion: opaque<ExpansionSnapshot>(),
			paddingEnd: Schema.Number,
			sticky: Sticky,
			pinnedEpoch: Schema.Number,
		},
	},
	(node: HTMLDivElement, _args, changes) =>
		Stream.callback<StreamMessage>(
			Effect.fnUntraced(function* (queue) {
				const controller = makeScrollController(node, (message) => {
					Queue.offerUnsafe(queue, message)
				})
				yield* Effect.addFinalizer(() => Effect.sync(controller.stop))
				yield* Stream.runForEach(changes, (inputs: ScrollInputs) =>
					Effect.sync(() => controller.apply(inputs)).pipe(
						Effect.flatMap((step) =>
							step === null ? Effect.void : runAutoScrollStep(step, Effect.sync(controller.followTail)),
						),
					),
				).pipe(Effect.forkScoped)
			}),
		),
)

// `ref={measureElement}` on a row: it reads `data-index` and watches the row's size, once the first two frames have passed.
const MeasureRow = Mount.make(
	'app/conversation-stream/MeasureRow',
	{
		args: {
			refs: opaque<StreamRefs>(),
			virtualizerRef: opaque<Ref<Virtualizer<HTMLDivElement, Element> | null>>(),
		},
	},
	(node: HTMLDivElement, { refs, virtualizerRef }) =>
		Effect.sync(() => {
			if (refs.measurement.deferring) {
				refs.measurement.pending.add(node)
				return
			}
			virtualizerRef.current?.measureElement(node)
		}).pipe(Effect.as(Component.noop)),
)

// `ref={pinnedUserRowRef}` and `ref={pinnedBlockRef}`: the rendered overlay pieces, whose heights the sticky sync reads.
// Registering reports once, so the sync runs again with the real heights.
const RegisterPinnedNode = Mount.make(
	'app/conversation-stream/RegisterPinnedNode',
	{ args: { refs: opaque<StreamRefs>(), slot: Schema.Literals(['pinnedUserRow', 'pinnedBlock']) } },
	(node: HTMLDivElement, { refs, slot }) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				refs[slot].current = node
			}),
			() =>
				Effect.sync(() => {
					if (refs[slot].current === node) {
						refs[slot].current = null
					}
				}),
		).pipe(Effect.as(WiredConversationStreamMessage.CompletedRegisterPinnedNode())),
)

// What the wired event row says that the stream does not act on: the card under a push is drawn from the event itself, and
// only the pinned prompt can be clicked.
const eventRowEvents = {
	ClickedPinnedUserMessage: () => undefined,
	ChangedPushToolCall: () => undefined,
}

interface RowContext {
	readonly sessionDetail: SessionDetail
	readonly taskDiffReview: PushCardDiffReview | null
	readonly root: RootDerived
	readonly isRunning: boolean
}

// The content of one virtual row, which React rendered as a fragment: the row, and the card under a push where there is one.
const rowContent = (h: Html.H<StreamMessage>, context: RowContext, item: VirtualStreamItem) => {
	const { sessionDetail, taskDiffReview, root, isRunning } = context
	const { sessionId } = sessionDetail
	if (item.type === 'compacted') {
		return [
			CompactedHistoryRow(h, {
				key: item.id,
				props: {
					id: item.id,
					eventCount: item.eventCount,
					revealedCount: item.revealedCount,
					isExpanded: item.isExpanded,
				},
			}),
		]
	}
	if (item.type === 'workblock') {
		// A folded block hides its rows, so the card lands under the block instead.
		const holdsLatestPush =
			!item.isExpanded &&
			root.latestPush !== null &&
			item.block.events.some((e) => e.id === root.latestPush?.eventId)
		return [
			WorkingBlockRow(h, {
				key: item.block.id,
				props: { block: item.block, isExpanded: item.isExpanded, isActive: item.isTail && isRunning },
			}),
			holdsLatestPush && root.latestPush
				? WiredGitHubPushCard(h, {
						key: `block:${root.latestPush.toolId}`,
						props: {
							sessionId,
							toolCallId: root.latestPush.toolId,
							artifactPanel: sessionDetail.artifactPanel,
							taskDiffReview,
						},
					})
				: null,
		]
	}
	const content =
		item.type === 'root'
			? [
					WiredAgentGroupEventRow(h, {
						key: item.group.parentAgent.id,
						props: { parentAgentEventId: item.group.parentAgent.id, sessionId, sessionDetail },
					}),
				]
			: [
					WiredConversationEventRow(h, {
						key: item.event.id,
						props: {
							eventId: item.event.id,
							sessionId: item.event.sessionId,
							isGroupItem: !!item.parentToolId,
							canForkFromMessage: item.event.id !== root.firstUserMessageId,
							presentation: 'stream',
							canClickPinnedUserMessage: false,
							sessionDetail,
						},
						onEmit: eventRowEvents,
					}),
					item.event.id === root.latestPush?.eventId
						? WiredGitHubPushCardForEvent(h, {
								sessionId,
								event: item.event,
								show: true,
								artifactPanel: sessionDetail.artifactPanel,
								taskDiffReview,
							})
						: null,
				]
	const renderedDepth = item.nestingDepth + (item.parentBlockId ? 1 : 0)
	return renderedDepth > 0
		? [
				h.div
					.class('border-l-2 border-muted/20')
					.style({ marginLeft: `${renderedDepth * 1.5}rem` })
					.children(content),
			]
		: content
}

/**
 * The virtualized conversation stream for the desktop session detail page. Reads events, handlers and the shared
 * virtualizer/navigation refs from the session detail it is given and populates those refs for the hooks that drive
 * keyboard navigation and scroll-to-event: `virtualizerRef` gets a vanilla `@tanstack/virtual-core` virtualizer (the one
 * `useVirtualizer` wrapped), `virtualItemsRef`, `visibleEventIndexRef`, `visibleItemCountRef` and `visibleItemsRef` follow
 * every change of the rows, and `scrollContainerRef` holds the scroll container while it is drawn. The refs are filled when
 * the stream's mount runs, a tick after it is drawn, not while drawing.
 *
 * Draw it as `WiredConversationStream(h, { props: { sessionDetail, taskDiffReview } })`. It owns the expansion state's
 * side effects as before: agents with a pending approval are opened, and the expansion sets are cleared when the session
 * changes or the stream goes away.
 */
export const WiredConversationStream = Html.component({
	name: 'WiredConversationStream',
	props: WiredConversationStreamProps,
	model: Schema.Struct({
		expansion: opaque<ExpansionSnapshot>(),
		snapshot: opaque<VirtualSnapshot>(),
		sticky: Sticky,
		// Counts the overlay pieces that registered, so the sticky sync runs again once they have a height.
		pinnedEpoch: Schema.Number,
		refs: opaque<StreamRefs>(),
	}),
	message: WiredConversationStreamMessage,
	restore: false,
}).make({
	init: () => ({
		expansion: expansionOf(useExpansionStore.getState()),
		snapshot: EMPTY_SNAPSHOT,
		sticky: NO_STICKY,
		pinnedEpoch: 0,
		refs: makeRefs(),
	}),
	update: {
		ChangedExpansion: ($, { expansion }) =>
			sameExpansion($.model.expansion, expansion) ? $.model : $.evolve({ expansion }),
		ChangedVirtualRows: ($, { snapshot }) => $.evolve({ snapshot }),
		ChangedSticky: ($, { sticky }) => (sameSticky($.model.sticky, sticky) ? $.model : $.evolve({ sticky })),
		CompletedRegisterPinnedNode: ($) => $.evolve({ pinnedEpoch: (epoch) => epoch + 1 }),
		// Set on pinned-prompt click so the pin stays hidden while the source row shows at the top.
		ClickedPinnedUserMessage: ($) => {
			const userEventId = $.model.sticky.userEventId
			if (!userEventId) {
				return $.model
			}
			const index = derivedOf($.props.sessionDetail, $.model.expansion).visibleEventIndex.get(userEventId)
			if (index == null) {
				return $.model
			}
			return $.evolve({ sticky: NO_STICKY }).run(
				PinUserMessage.make({
					userEventId,
					index,
					virtualizerRef: $.props.sessionDetail.virtualizerRef,
					refs: $.model.refs,
				}),
			)
		},
		CompletedPinUserMessage: ($) => $.evolve({ sticky: NO_STICKY }),
		FoundPendingApprovalAgents: ($, { agentIds }) => $.run(ExpandPendingAgents.make({ agentIds })),
		RequestedReanchorStreamingRows: ($) =>
			$.run(ReanchorToBottom.make({ jumpToBottom: $.props.sessionDetail.jumpToBottom })),
		RequestedOpenArtifactStreamingRows: ($, { artifactId }) =>
			$.run(
				OpenArtifact.make({
					handleArtifactClick: $.props.sessionDetail.artifactPanel.handleArtifactClick,
					artifactId,
				}),
			),
	},
	subscriptions: ({ model, props }) => {
		const { sessionDetail } = props
		const pendingAgentIds = foldedAgentsWithPendingApprovals(sessionDetail, model.expansion)
		return [
			Subscription.make(
				'expansion',
				zustandStream(useExpansionStore).pipe(
					Stream.map((state) =>
						WiredConversationStreamMessage.ChangedExpansion({ expansion: expansionOf(state) }),
					),
				),
			),
			// Auto-expand agents with pending approvals: the effect ran whenever the groups or the expanded set changed,
			// and acted only when a folded agent had one.
			pendingAgentIds.length > 0 &&
				Subscription.make('expand-pending-agents', [JSON.stringify(pendingAgentIds)], () =>
					Stream.make(
						WiredConversationStreamMessage.FoundPendingApprovalAgents({ agentIds: pendingAgentIds }),
					),
				),
			// Clear expansion state when the component goes away or the session changes.
			Subscription.make('clear-expansion', [sessionDetail.sessionId], () =>
				heldStream({
					hold: () => () => {
						useExpansionStore.getState().clear()
					},
				}),
			),
		]
	},
	view: (h, model) => {
		const { sessionDetail, taskDiffReview } = h.props
		const { sessionId, session, conversation, isRunning, nextStep, artifactPanel } = sessionDetail
		const derived = derivedOf(sessionDetail, model.expansion)
		const root = rootDerivedOf(conversation.rootEvents)
		const { sticky, refs } = model
		const paddingEnd = nextStep.nextStepVisible ? NEXT_STEP_INDICATOR_CLEARANCE_PX : 0
		const stickyBlockItem = sticky.blockId
			? derived.virtualItems.find((it) => it.type === 'workblock' && it.block.id === sticky.blockId)
			: undefined
		const stickyUserEventId = sticky.userEventId
		const rowContext: RowContext = { sessionDetail, taskDiffReview, root, isRunning }

		return h.div.class('relative flex min-h-0 flex-1 flex-col').children(
			root.latestPush &&
				WiredGitHubPushAttention(h, {
					props: {
						sessionId,
						toolCallId: root.latestPush.toolId,
						sidebarTab: artifactPanel.sidebarTab,
						isSidebarCollapsed: artifactPanel.isSidebarCollapsed,
					},
				}),
			(stickyUserEventId || stickyBlockItem?.type === 'workblock' || sticky.agentEventId) &&
				h.div.class('absolute inset-x-0 top-0 z-20 bg-background shadow-sm').children(
					stickyUserEventId &&
						h.div.onMount(RegisterPinnedNode({ refs, slot: 'pinnedUserRow' })).children(
							WiredConversationEventRow(h, {
								key: `pinned:${stickyUserEventId}`,
								props: {
									eventId: stickyUserEventId,
									sessionId,
									isGroupItem: false,
									canForkFromMessage: stickyUserEventId !== root.firstUserMessageId,
									presentation: 'pinned-user-message',
									canClickPinnedUserMessage: true,
									sessionDetail,
								},
								onEmit: {
									...eventRowEvents,
									ClickedPinnedUserMessage: () =>
										WiredConversationStreamMessage.ClickedPinnedUserMessage(),
								},
							}),
						),
					stickyBlockItem?.type === 'workblock' &&
						h.div.onMount(RegisterPinnedNode({ refs, slot: 'pinnedBlock' })).children(
							WorkingBlockRow(h, {
								key: `pinned:${stickyBlockItem.block.id}`,
								props: {
									block: stickyBlockItem.block,
									isExpanded: true,
									isActive: stickyBlockItem.isTail && isRunning,
								},
							}),
						),
					sticky.agentEventId &&
						h.div.class(sticky.agentInBlock && 'ml-6 border-l-2 border-muted/20').children(
							WiredAgentGroupEventRow(h, {
								key: `pinned:${sticky.agentEventId}`,
								props: { parentAgentEventId: sticky.agentEventId, sessionId, sessionDetail },
							}),
						),
				),
			h.div
				.class('min-h-0 flex-1 overflow-y-auto')
				.attr('data-conversation-container', 'true')
				.onMount(
					ConversationScroll({
						sessionDetail,
						refs,
						derived,
						root,
						expansion: model.expansion,
						paddingEnd,
						sticky,
						pinnedEpoch: model.pinnedEpoch,
					}),
				)
				.children(
					h.div.style({ height: `${model.snapshot.totalSize}px`, position: 'relative' }).children(
						model.snapshot.rows.map((row) =>
							h.div
								.key(row.key)
								.attr('data-index', String(row.index))
								.style({
									position: 'absolute',
									top: '0px',
									left: '0px',
									width: '100%',
									transform: `translateY(${row.start}px)`,
								})
								.onMount(MeasureRow({ refs, virtualizerRef: sessionDetail.virtualizerRef }))
								.children(rowContent(h, rowContext, row.item)),
						),
					),
					StreamingRowsContainer(h, {
						key: sessionId,
						props: {
							sessionId,
							sessionTaskId: session.task_id,
							scrollContainerRef: refs.parent,
							isAtBottomRef: refs.isAtBottom,
							renderedConversationEventIds: derived.visibleEventIndex,
							savedEventIds: conversation.savedEventIds,
							sessionStatus: session.status,
							taskId: session.task_id,
							streamingRowsActiveRef: refs.streamingRowsActive,
						},
						onEmit: {
							RequestedReanchor: () => WiredConversationStreamMessage.RequestedReanchorStreamingRows(),
							RequestedOpenArtifact: ({ artifactId }) =>
								WiredConversationStreamMessage.RequestedOpenArtifactStreamingRows({ artifactId }),
						},
					}),
				),
		)
	},
})
