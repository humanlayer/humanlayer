import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { VirtualList } from '@effect/ui-kit/VirtualList'
import { Html } from '@effect/ui/html'
import { Card, CardContent } from '@humanlayer/ui/components/card.ui'
import {
	type AgentEventGroup,
	buildAgentGroups,
	type ConversationEvent,
	createToolResultsByKey,
} from '@humanlayer/ui/components/conversation-stream'
import { VerticalMinimap } from '@humanlayer/ui/components/vertical-minimap.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Clock, Effect, Schema, Stream } from 'effect'

import { useExpansionStore } from '@/hooks/stores/expansionStore'
import { eventsToMinimapEvents } from '@/utils/sidebar-transforms'

import { AgentGroupEventRow } from './AgentGroupEventRow.ui'
import { ConversationEventRow } from './ConversationEventRow.ui'
import { generateStressConversation } from './mock-data'

type MinimapEvents = ReturnType<typeof eventsToMinimapEvents>

declare global {
	interface Window {
		__riptidePerf?: Record<string, unknown>
	}
}

const HEARTBEAT_INTERVAL_MS = 100
const NODE_COUNT_INTERVAL_MS = 1000
const ESTIMATED_ROW_HEIGHT_PX = 100
const WORKING_DIR = '/Users/dev/project'

const HarnessVariant = Schema.Literals(['virtualized', 'virtualized-sidebar', 'virtualized-no-measure'])

export const ConversationStreamStressHarnessProps = Schema.Struct({
	scenario: Schema.optional(
		Schema.Literals(['mixed', 'flat', 'large-results', 'large-expanded-agent', 'many-agents', 'many-approvals']),
	),
	variant: Schema.optional(HarnessVariant),
	eventCount: Schema.optional(Schema.Number),
	largeContentBytes: Schema.optional(Schema.Number),
	subAgentEventCount: Schema.optional(Schema.Number),
	initiallyExpandGroups: Schema.optional(Schema.Boolean),
	overscan: Schema.optional(Schema.Number),
})

type HarnessProps = Schema.Schema.Type<typeof ConversationStreamStressHarnessProps>

type VirtualStreamItem =
	| { type: 'root'; event: ConversationEvent; group: AgentEventGroup }
	| { type: 'event'; event: ConversationEvent; parentToolId?: string }

interface StressData {
	readonly events: ConversationEvent[]
	readonly toolResultsByKey: Record<string, ConversationEvent>
	readonly agentGroups: Map<string, AgentEventGroup>
	readonly rootEvents: ConversationEvent[]
	readonly minimapEvents: MinimapEvents
}

const ConversationStreamStressHarnessMessage = UiSchema.TaggedEnum({
	ChangedExpandedAgents: { expandedAgents: opaque<Set<string>>() },
	TickedHeartbeat: { driftMs: Schema.Number },
	TickedNodeCount: { nodeCount: Schema.Number },
	ChangedFocusedRow: { eventId: Schema.NullOr(Schema.String) },
	RequestedToggleAgentGroupRow: { agentId: Schema.String },
	PickedMinimapEvent: { eventId: Schema.String },
})

const ToggleAgentGroup = Command.make(
	'app/conversation-stream/ToggleStressAgentGroup',
	{ args: { agentId: Schema.String } },
	({ agentId }) => Effect.sync(() => useExpansionStore.getState().toggle(agentId)).pipe(Effect.as(Component.noop)),
)

// The harness owns the expansion store while it is mounted, and the perf probe the page reads.
const SynchronizeStressHarness = Mount.make(
	'SynchronizeStressHarness',
	{
		args: {
			taskIds: Schema.Array(Schema.String),
			initiallyExpandGroups: Schema.Boolean,
			scenario: Schema.String,
			variant: Schema.String,
			eventCount: Schema.Number,
			rootEventCount: Schema.Number,
			agentGroupCount: Schema.Number,
			heartbeatMaxDriftMs: Schema.Number,
			nodeCount: Schema.Number,
			virtualItemCount: Schema.Number,
			renderedVirtualItems: Schema.Number,
		},
	},
	(_node: HTMLElement, args, changes) =>
		Effect.gen(function* () {
			yield* Effect.acquireRelease(
				Effect.sync(() => {
					const { clear, expand } = useExpansionStore.getState()
					clear()
					if (args.initiallyExpandGroups) {
						for (const taskId of args.taskIds) {
							expand(taskId)
						}
					}
				}),
				() => Effect.sync(() => useExpansionStore.getState().clear()),
			)
			yield* Stream.runForEach(changes, (next) =>
				Effect.sync(() => {
					window.__riptidePerf = {
						scenario: next.scenario,
						variant: next.variant,
						eventCount: next.eventCount,
						rootEventCount: next.rootEventCount,
						agentGroupCount: next.agentGroupCount,
						heartbeatMaxDriftMs: next.heartbeatMaxDriftMs,
						nodeCount: next.nodeCount,
						virtualItemCount: next.virtualItemCount,
						renderedVirtualItems: next.renderedVirtualItems,
					}
				}),
			)
		}).pipe(Effect.as(Component.noop)),
)

// How late each tick of a 100ms heartbeat ran: the page's main thread stalling shows as drift.
const heartbeatDriftStream = Stream.unwrap(
	Effect.gen(function* () {
		let last = yield* Clock.currentTimeMillis
		return Stream.tick(`${HEARTBEAT_INTERVAL_MS} millis`).pipe(
			Stream.drop(1),
			Stream.mapEffect(() =>
				Clock.currentTimeMillis.pipe(
					Effect.map((now) => {
						const drift = Math.max(0, now - last - HEARTBEAT_INTERVAL_MS)
						last = now
						return drift
					}),
				),
			),
		)
	}),
)

const nodeCountStream = Stream.tick(`${NODE_COUNT_INTERVAL_MS} millis`).pipe(
	Stream.map(() => document.querySelectorAll('*').length),
)

const virtualItemsOf = (data: StressData, expandedAgents: ReadonlySet<string>): VirtualStreamItem[] => {
	const items: VirtualStreamItem[] = []
	for (const event of data.rootEvents) {
		const agentGroup = event.toolId ? data.agentGroups.get(event.toolId) : undefined
		if (agentGroup) {
			items.push({ type: 'root', event, group: agentGroup })
			if (event.toolId && expandedAgents.has(event.toolId)) {
				for (const subEvent of agentGroup.subAgentEvents) {
					if (subEvent.eventType !== 'tool_result') {
						items.push({ type: 'event', event: subEvent, parentToolId: event.toolId })
					}
				}
			}
			continue
		}
		items.push({ type: 'event', event })
	}
	return items
}

const settingsOf = (props: HarnessProps) => ({
	scenario: props.scenario ?? 'flat',
	variant: props.variant ?? 'virtualized-sidebar',
	eventCount: props.eventCount ?? 1000,
	largeContentBytes: props.largeContentBytes ?? 25_000,
	subAgentEventCount: props.subAgentEventCount,
	initiallyExpandGroups: props.initiallyExpandGroups ?? false,
	overscan: props.overscan ?? 20,
})

const noEmit = () => undefined

/**
 * Stress harness for the virtualized conversation stream (Storybook only): generated conversations, a measured or
 * unmeasured virtual list, an optional minimap, and a `window.__riptidePerf` probe.
 *
 * Draw it as `ConversationStreamStressHarness(h, { props: { scenario?, variant?, eventCount?, largeContentBytes?,
 * subAgentEventCount?, initiallyExpandGroups?, overscan? } })`. The generated conversation is seeded in `init`: re-key
 * it to generate another.
 */
export const ConversationStreamStressHarness = Html.component({
	name: 'ConversationStreamStressHarness',
	props: ConversationStreamStressHarnessProps,
	model: Schema.Struct({
		data: opaque<StressData>(),
		expandedAgents: opaque<Set<string>>(),
		virtualItems: opaque<VirtualStreamItem[]>(),
		focusedEventId: Schema.NullOr(Schema.String),
		heartbeatMaxDriftMs: Schema.Number,
		nodeCount: Schema.Number,
		scrollRequest: Schema.NullOr(Schema.Struct({ index: Schema.Number, id: Schema.Number })),
	}),
	message: ConversationStreamStressHarnessMessage,
}).make({
	init: ($) => {
		const { scenario, eventCount, largeContentBytes, subAgentEventCount } = settingsOf($.props)
		const { events } = generateStressConversation({ scenario, eventCount, largeContentBytes, subAgentEventCount })
		const toolResultsByKey = createToolResultsByKey(events)
		const grouping = buildAgentGroups(events, toolResultsByKey)
		const data: StressData = {
			events,
			toolResultsByKey,
			agentGroups: grouping.agentGroups,
			rootEvents: grouping.rootEvents,
			minimapEvents: eventsToMinimapEvents(events),
		}
		const { expandedAgents } = useExpansionStore.getState()
		return {
			data,
			expandedAgents,
			virtualItems: virtualItemsOf(data, expandedAgents),
			focusedEventId: null,
			heartbeatMaxDriftMs: 0,
			nodeCount: 0,
			scrollRequest: null,
		}
	},
	update: {
		ChangedExpandedAgents: ($, { expandedAgents }) =>
			$.evolve({ expandedAgents, virtualItems: virtualItemsOf($.model.data, expandedAgents) }),
		TickedHeartbeat: ($, { driftMs }) =>
			driftMs > $.model.heartbeatMaxDriftMs ? $.evolve({ heartbeatMaxDriftMs: driftMs }) : $.model,
		TickedNodeCount: ($, { nodeCount }) => $.evolve({ nodeCount }),
		ChangedFocusedRow: ($, { eventId }) => $.evolve({ focusedEventId: eventId }),
		RequestedToggleAgentGroupRow: ($, { agentId }) => $.run(ToggleAgentGroup.make({ agentId })),
		PickedMinimapEvent: ($, { eventId }) => {
			const index = $.model.virtualItems.findIndex((item) => item.event.id === eventId)
			return index >= 0
				? $.evolve({
						focusedEventId: eventId,
						scrollRequest: { index, id: ($.model.scrollRequest?.id ?? 0) + 1 },
					})
				: $.evolve({ focusedEventId: eventId })
		},
	},
	subscriptions: () => [
		Subscription.make(
			'expanded-agents',
			zustandStream(useExpansionStore, (state) => state.expandedAgents).pipe(
				Stream.map((expandedAgents) =>
					ConversationStreamStressHarnessMessage.ChangedExpandedAgents({ expandedAgents }),
				),
			),
		),
		Subscription.make(
			'heartbeat',
			heartbeatDriftStream.pipe(
				Stream.map((driftMs) => ConversationStreamStressHarnessMessage.TickedHeartbeat({ driftMs })),
			),
		),
		Subscription.make(
			'node-count',
			nodeCountStream.pipe(
				Stream.map((nodeCount) => ConversationStreamStressHarnessMessage.TickedNodeCount({ nodeCount })),
			),
		),
	],
	view: (h, model) => {
		const { scenario, variant, overscan, initiallyExpandGroups } = settingsOf(h.props)
		const { data, virtualItems, expandedAgents, focusedEventId, scrollRequest } = model
		const keys = virtualItems.map((item) => item.event.id)

		const row = (item: VirtualStreamItem) => {
			const event = item.event
			if (item.type === 'root') {
				const agentGroup = item.group
				const agentId = agentGroup.parentAgent.toolId
				return AgentGroupEventRow(h, {
					key: event.id,
					props: {
						group: agentGroup,
						isExpanded: !!agentId && expandedAgents.has(agentId),
						toolResultsByKey: data.toolResultsByKey,
						workingDir: WORKING_DIR,
						isFocused: focusedEventId === agentGroup.parentAgent.id,
						focusedEventId,
						shouldIgnoreMouseEvent: () => false,
						approvingApprovalId: null,
						denyingApprovalId: null,
						isInterrupted: false,
						isSessionActive: false,
						isCurrentTurn: true,
						sessionTaskId: null,
						canCopy: true,
						renderChildren: false,
					},
					onEmit: {
						RequestedToggle: () =>
							agentId
								? ConversationStreamStressHarnessMessage.RequestedToggleAgentGroupRow({ agentId })
								: undefined,
						ChangedFocus: ({ eventId }) =>
							ConversationStreamStressHarnessMessage.ChangedFocusedRow({ eventId }),
						RequestedModal: noEmit,
						RequestedOpenFile: noEmit,
						RequestedApprove: noEmit,
						RequestedApproveWithSuggestions: noEmit,
						RequestedStartDeny: noEmit,
						RequestedCancelDeny: noEmit,
						RequestedSubmitDeny: noEmit,
						RequestedCopy: noEmit,
						RequestedFork: noEmit,
						RequestedNextStep: noEmit,
						RequestedViewArtifact: noEmit,
						RequestedShareArtifact: noEmit,
						ClickedPinnedUserMessage: noEmit,
						RequestedOpenArtifact: noEmit,
					},
				})
			}
			return ConversationEventRow(h, {
				key: event.id,
				props: {
					event,
					toolResult: event.toolId ? data.toolResultsByKey[event.toolId] : undefined,
					isGroupItem: !!item.parentToolId,
					workingDir: WORKING_DIR,
					isFocused: focusedEventId === event.id,
					shouldIgnoreMouseEvent: () => false,
					sessionTaskId: null,
					canCopy: true,
				},
				onEmit: {
					ChangedFocus: ({ eventId }) =>
						ConversationStreamStressHarnessMessage.ChangedFocusedRow({ eventId }),
					RequestedModal: noEmit,
					RequestedOpenFile: noEmit,
					RequestedApprove: noEmit,
					RequestedApproveWithSuggestions: noEmit,
					RequestedStartDeny: noEmit,
					RequestedCancelDeny: noEmit,
					RequestedSubmitDeny: noEmit,
					RequestedCopy: noEmit,
					RequestedFork: noEmit,
					RequestedNextStep: noEmit,
					RequestedViewArtifact: noEmit,
					RequestedShareArtifact: noEmit,
					ClickedPinnedUserMessage: noEmit,
					RequestedOpenArtifact: noEmit,
				},
			})
		}

		return VirtualList(h, {
			props: {
				keys,
				itemSize: ESTIMATED_ROW_HEIGHT_PX,
				measure: variant !== 'virtualized-no-measure',
				overscan,
				layout: 'absolute',
				initialCount: overscan,
				scrollTo:
					scrollRequest === null
						? undefined
						: {
								target: { _tag: 'Index' as const, index: scrollRequest.index },
								align: 'center',
								id: scrollRequest.id,
							},
			},
			view: (virtualList) =>
				h.div
					.class('h-screen flex flex-col bg-background text-foreground')
					.attrs({ 'data-riptide-stress-harness': 'true' })
					.onMount(
						SynchronizeStressHarness({
							taskIds: [...data.agentGroups.keys()],
							initiallyExpandGroups,
							scenario,
							variant,
							eventCount: data.events.length,
							rootEventCount: data.rootEvents.length,
							agentGroupCount: data.agentGroups.size,
							heartbeatMaxDriftMs: model.heartbeatMaxDriftMs,
							nodeCount: model.nodeCount,
							virtualItemCount: virtualItems.length,
							renderedVirtualItems: virtualList.items.length,
						}),
					)
					.children(
						h.div
							.class('shrink-0 flex items-center gap-3 border-b px-3 py-2 text-xs font-mono')
							.children(
								h.span.children(`scenario: ${scenario}`),
								h.span.children(`variant: ${variant}`),
								h.span.children(`events: ${data.events.length}`),
								h.span.children(`root: ${data.rootEvents.length}`),
								h.span.children(`virtual: ${virtualItems.length}`),
								h.span.children(`groups: ${data.agentGroups.size}`),
								h.span.children(`nodes: ${model.nodeCount}`),
								h.span.children(`max drift: ${model.heartbeatMaxDriftMs.toFixed(0)}ms`),
							),

						h.div
							.class('grid flex-1 min-h-0')
							.style({ gridTemplateColumns: variant === 'virtualized-sidebar' ? '1fr 320px' : '1fr' })
							.children(
								Card(h, { class: 'm-3 min-h-0 overflow-hidden' }).children(
									CardContent(h, { class: 'h-full p-0' }).children(
										virtualList
											.viewport(h.div)
											// The kit makes an overflowing viewport a tab stop; the React list had none.
											.attr('tabindex', undefined)
											.class('h-full overflow-y-auto')
											.attrs({ 'data-conversation-container': 'true' })
											.children(
												virtualList.list(h.div).children(
													virtualList.items.map((index) => {
														const item = virtualItems[index]
														const key = keys[index]
														if (item === undefined || key === undefined) {
															return undefined
														}
														return virtualList
															.item({ element: h.div.key(key), index })
															.children(row(item))
													}),
												),
											),
									),
								),

								variant === 'virtualized-sidebar'
									? Card(h, { class: 'm-3 ml-0 min-h-0 overflow-hidden' }).children(
											CardContent(h, { class: 'h-full p-2' }).children(
												VerticalMinimap(h, {
													props: {
														events: data.minimapEvents,
														focusedEventId,
														maxEventIndex: data.events.length - 1,
													},
													onEmit: {
														Picked: ({ eventId }) =>
															ConversationStreamStressHarnessMessage.PickedMinimapEvent({
																eventId,
															}),
													},
												}),
											),
										)
									: null,
							),
					),
		})
	},
})
