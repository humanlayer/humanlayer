import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { heldStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { eq } from '@tanstack/db'
import { Clock, Effect, Schema, Stream } from 'effect'
import type { MutableRefObject } from 'react'

import type { RiptideStreamDB } from '@/collections/stream'
import { liveQueryStream, noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { inProgressTextBlocksStream, unsavedTextBlockStarts } from '@/hooks/useInProgressTextBlocks.ui'
import { inProgressThinkingBlocksStream, unsavedThinkingBlockStarts } from '@/hooks/useInProgressThinkingBlocks.ui'
import type { StreamDBState } from '@/hooks/useStreamDB.ui'
import { streamDBStream } from '@/hooks/useStreamDB.ui'
import { captureException } from '@/integrations/sentry/sentry'
import { logger } from '@/lib/logger'

import {
	findNewestStreamEventAlreadyDeliveredBySync,
	shouldHideStreamBlockBecauseNewerSyncRowsRendered,
} from './streamingHandoffSuppression'
import { StreamingTextRow } from './StreamingTextRow.ui'
import { StreamingThinkingRow } from './StreamingThinkingRow.ui'

const streamedEventsStream = (sessionId: string, db: RiptideStreamDB) =>
	liveQueryStream((q) =>
		q.from({ event: db.collections.conversationEvents }).where(({ event }) => eq(event.session_id, sessionId)),
	)

const textStopsStream = (sessionId: string, db: RiptideStreamDB) =>
	liveQueryStream((q) =>
		q.from({ stop: db.collections.textBlockStops }).where(({ stop }) => eq(stop.session_id, sessionId)),
	)

const thinkingStopsStream = (sessionId: string, db: RiptideStreamDB) =>
	liveQueryStream((q) =>
		q.from({ stop: db.collections.thinkingBlockStops }).where(({ stop }) => eq(stop.session_id, sessionId)),
	)

type TextStartsRead = Stream.Success<ReturnType<typeof inProgressTextBlocksStream>>
type ThinkingStartsRead = Stream.Success<ReturnType<typeof inProgressThinkingBlocksStream>>
type EventsRead = Stream.Success<ReturnType<typeof streamedEventsStream>>
type TextStopsRead = Stream.Success<ReturnType<typeof textStopsStream>>
type ThinkingStopsRead = Stream.Success<ReturnType<typeof thinkingStopsStream>>

// What the React component took as refs and callbacks stays as the ref objects the caller owns (`scrollContainerRef`, `isAtBottomRef`
// and `streamingRowsActiveRef` are read and written, never rendered) and as events. `sessionTaskId` is
// `use(SessionDetailContext)?.session.task_id`, which the markdown inside reads. `onStreamingRowsSettled` is `RequestedReanchor`.
export const StreamingRowsContainerProps = Schema.Struct({
	sessionId: Schema.String,
	sessionTaskId: Schema.NullOr(Schema.String),
	scrollContainerRef: opaque<MutableRefObject<HTMLDivElement | null>>(),
	isAtBottomRef: opaque<MutableRefObject<boolean>>(),
	renderedConversationEventIds: opaque<{ has: (id: string) => boolean }>(),
	// Membership from the main saved-event query, including rows not rendered in the timeline.
	savedEventIds: opaque<ReadonlySet<string>>(),
	sessionStatus: Schema.String,
	taskId: Schema.NullOr(Schema.String),
	// Published true while streaming rows are mounted so the item-growth auto-scroll can use the cheap resize pin.
	streamingRowsActiveRef: opaque<MutableRefObject<boolean>>(),
})

// `RequestedReanchor` fires once when the last streaming row hands off while pinned to the bottom.
export const StreamingRowsContainerEvents = UiSchema.TaggedEnum({
	RequestedReanchor: {},
	RequestedOpenArtifact: { artifactId: Schema.String },
})

const StreamingRowsContainerMessage = UiSchema.TaggedEnum({
	ChangedStreamDb: { state: opaque<StreamDBState>() },
	ChangedTextStarts: { read: opaque<TextStartsRead>() },
	ChangedThinkingStarts: { read: opaque<ThinkingStartsRead>() },
	ChangedStreamedEvents: { read: opaque<EventsRead>() },
	ChangedTextStops: { read: opaque<TextStopsRead>() },
	ChangedThinkingStops: { read: opaque<ThinkingStopsRead>() },
	ChangedStreamingRenderingEnabled: { enabled: Schema.Boolean },
	ChangedStreamingRows: { has: Schema.Boolean },
	PublishedStreamingRows: { shouldReanchor: Schema.Boolean },
	Ticked: { now: Schema.Number },
	RequestedOpenArtifactStreamingRow: { artifactId: Schema.String },
})

type StreamingRowsContainerProps = typeof StreamingRowsContainerProps.Type

const StreamingRowsContainerModel = Schema.Struct({
	streamDb: Schema.NullOr(opaque<RiptideStreamDB>()),
	// Counts the dbs the stream hook made: the live queries restart when the db changes.
	dbVersion: Schema.Number,
	textStarts: opaque<TextStartsRead>(),
	thinkingStarts: opaque<ThinkingStartsRead>(),
	streamedEvents: opaque<EventsRead>(),
	textStops: opaque<TextStopsRead>(),
	thinkingStops: opaque<ThinkingStopsRead>(),
	streamingRenderingEnabled: Schema.Boolean,
	hadStreamingRows: Schema.Boolean,
	loggedAt: opaque<ReadonlyMap<string, number>>(),
})

type Model = typeof StreamingRowsContainerModel.Type

type TextStart = NonNullable<TextStartsRead['data']>[number]
type ThinkingStart = NonNullable<ThinkingStartsRead['data']>[number]

type StreamingBlock =
	| { readonly blockType: 'text'; readonly block: TextStart }
	| { readonly blockType: 'thinking'; readonly block: ThinkingStart }

// The `useMemo` chain of the component: raw blocks, the newest streamed event sync already delivered, then the blocks that are not stale.
const streamingBlocksOf = (model: Model, props: StreamingRowsContainerProps): ReadonlyArray<StreamingBlock> => {
	const textBlocks = unsavedTextBlockStarts(model.textStarts.data ?? [], props.savedEventIds).map(
		(block): StreamingBlock => ({ blockType: 'text', block }),
	)
	const thinkingBlocks = unsavedThinkingBlockStarts(model.thinkingStarts.data ?? [], props.savedEventIds).map(
		(block): StreamingBlock => ({ blockType: 'thinking', block }),
	)
	const rawBlocks = [...textBlocks, ...thinkingBlocks].sort(
		(a, b) =>
			a.block.message_seq - b.block.message_seq ||
			a.block.block_seq - b.block.block_seq ||
			a.block.conversation_event_id.localeCompare(b.block.conversation_event_id),
	)
	const streamedEvents = model.streamedEvents.data ?? []
	const newestStreamEventAlreadyDeliveredBySync = findNewestStreamEventAlreadyDeliveredBySync(
		[...streamedEvents],
		props.savedEventIds,
	)
	return rawBlocks.filter(
		({ block }) =>
			!shouldHideStreamBlockBecauseNewerSyncRowsRendered(
				block,
				newestStreamEventAlreadyDeliveredBySync,
				props.savedEventIds,
			),
	)
}

const hasStreamingRowsOf = (model: Model, blocks: ReadonlyArray<StreamingBlock>) =>
	model.streamingRenderingEnabled && blocks.length > 0

interface StreamHandoffDiagnosticBlock {
	readonly blockType: 'text' | 'thinking'
	readonly conversationEventId: string
	readonly messageSeq: number
	readonly blockSeq: number
	readonly blockSessionId: string
	readonly startTimestamp: number
	readonly stopTimestamp?: number | undefined
	readonly hasSyncedConversationEvent: boolean
	readonly hasRenderedConversationEvent: boolean
}

const diagnosticBlocksOf = (
	model: Model,
	props: StreamingRowsContainerProps,
	blocks: ReadonlyArray<StreamingBlock>,
): ReadonlyArray<StreamHandoffDiagnosticBlock> => {
	const textStopsByConversationEventId = new Map(
		(model.textStops.data ?? []).map((stop) => [stop.conversation_event_id, stop]),
	)
	const thinkingStopsByConversationEventId = new Map(
		(model.thinkingStops.data ?? []).map((stop) => [stop.conversation_event_id, stop]),
	)
	return blocks.map(({ blockType, block }) => {
		const stop =
			blockType === 'text'
				? textStopsByConversationEventId.get(block.conversation_event_id)
				: thinkingStopsByConversationEventId.get(block.conversation_event_id)

		return {
			blockType,
			conversationEventId: block.conversation_event_id,
			messageSeq: block.message_seq,
			blockSeq: block.block_seq,
			blockSessionId: block.session_id,
			startTimestamp: block.timestamp,
			stopTimestamp: stop?.timestamp,
			hasSyncedConversationEvent: props.savedEventIds.has(block.conversation_event_id),
			hasRenderedConversationEvent: props.renderedConversationEventIds.has(block.conversation_event_id),
		}
	})
}

type StreamHandoffMismatchReason =
	| 'rendered_but_sync_has_event'
	| 'route_has_event_but_streaming_row_rendered'
	| 'stopped_block_missing_synced_event'
	| 'old_unstopped_stream_block'
	| 'stream_block_session_mismatch'
	| 'duplicate_rendered_streaming_block_id'

interface HandoffPayload {
	readonly sessionId: string
	readonly taskId: string | null
	readonly conversationEventId: string
	readonly blockType?: 'text' | 'thinking'
	readonly messageSeq?: number
	readonly blockSeq?: number
	readonly sessionStatus?: string
	readonly blockSessionId?: string
	readonly stopAgeMs?: number
	readonly ageMs?: number
	readonly count?: number
}

interface HandoffReport {
	readonly reason: StreamHandoffMismatchReason
	readonly payload: HandoffPayload
}

const HANDOFF_STOPPED_GRACE_MS = 10_000
const HANDOFF_STOPPED_RUNNING_GRACE_MS = 30_000
const HANDOFF_OLD_UNSTOPPED_GRACE_MS = 60_000
const HANDOFF_OLD_UNSTOPPED_RUNNING_GRACE_MS = 5 * 60_000
const HANDOFF_MISMATCH_REPEAT_MS = 60_000
const HANDOFF_DIAGNOSTIC_INTERVAL = '10 seconds'

const isActiveSessionStatus = (sessionStatus?: string) => sessionStatus === 'running' || sessionStatus === 'launching'

// The body of `checkForMismatches` with `logStreamHandoffMismatchOnce`'s throttle: what to report now, and the throttle map after it.
const checkForMismatches = (input: {
	readonly now: number
	readonly sessionId: string
	readonly taskId: string | null
	readonly sessionStatus: string
	readonly blocks: ReadonlyArray<StreamHandoffDiagnosticBlock>
	readonly loggedAt: ReadonlyMap<string, number>
}) => {
	const { now, sessionId, taskId, sessionStatus } = input
	const loggedAt = new Map(input.loggedAt)
	const reports: Array<HandoffReport> = []
	const reportOnce = (key: string, reason: StreamHandoffMismatchReason, payload: HandoffPayload) => {
		const lastLoggedAt = loggedAt.get(key)
		if (lastLoggedAt && now - lastLoggedAt < HANDOFF_MISMATCH_REPEAT_MS) {
			return
		}
		loggedAt.set(key, now)
		reports.push({ reason, payload })
	}

	const duplicateCounts = new Map<string, number>()
	for (const block of input.blocks) {
		duplicateCounts.set(block.conversationEventId, (duplicateCounts.get(block.conversationEventId) ?? 0) + 1)
	}

	for (const [conversationEventId, count] of duplicateCounts.entries()) {
		if (count <= 1) {
			continue
		}
		reportOnce(
			`${conversationEventId}:duplicate_rendered_streaming_block_id`,
			'duplicate_rendered_streaming_block_id',
			{
				sessionId,
				taskId,
				conversationEventId,
				count,
			},
		)
	}

	const running = isActiveSessionStatus(sessionStatus)

	for (const block of input.blocks) {
		const basePayload: HandoffPayload = {
			sessionId,
			taskId,
			conversationEventId: block.conversationEventId,
			blockType: block.blockType,
			messageSeq: block.messageSeq,
			blockSeq: block.blockSeq,
			sessionStatus,
		}

		if (block.blockSessionId !== sessionId) {
			reportOnce(`${block.conversationEventId}:stream_block_session_mismatch`, 'stream_block_session_mismatch', {
				...basePayload,
				blockSessionId: block.blockSessionId,
			})
		}

		if (block.hasSyncedConversationEvent) {
			reportOnce(
				`${block.conversationEventId}:rendered_but_sync_has_event`,
				'rendered_but_sync_has_event',
				basePayload,
			)
		}

		if (block.hasRenderedConversationEvent) {
			reportOnce(
				`${block.conversationEventId}:route_has_event_but_streaming_row_rendered`,
				'route_has_event_but_streaming_row_rendered',
				basePayload,
			)
		}

		if (block.stopTimestamp) {
			const stopAgeMs = now - block.stopTimestamp
			const graceMs = running ? HANDOFF_STOPPED_RUNNING_GRACE_MS : HANDOFF_STOPPED_GRACE_MS
			if (!block.hasSyncedConversationEvent && stopAgeMs > graceMs) {
				reportOnce(
					`${block.conversationEventId}:stopped_block_missing_synced_event`,
					'stopped_block_missing_synced_event',
					{ ...basePayload, stopAgeMs },
				)
			}
			continue
		}

		const ageMs = now - block.startTimestamp
		const graceMs = running ? HANDOFF_OLD_UNSTOPPED_RUNNING_GRACE_MS : HANDOFF_OLD_UNSTOPPED_GRACE_MS
		if (ageMs > graceMs) {
			reportOnce(`${block.conversationEventId}:old_unstopped_stream_block`, 'old_unstopped_stream_block', {
				...basePayload,
				ageMs,
			})
		}
	}

	return { reports, loggedAt }
}

// The tail of `logStreamHandoffMismatchOnce`: the warning and the Sentry report.
const LogHandoffMismatches = Command.make(
	'app/conversation-stream/LogHandoffMismatches',
	{ args: { reports: opaque<ReadonlyArray<HandoffReport>>() } },
	({ reports }) =>
		Effect.sync(() => {
			for (const { reason, payload } of reports) {
				logger.warn('Stream handoff mismatch detected', { reason, ...payload })
				captureException(new Error('Stream handoff mismatch detected'), {
					tags: {
						area: 'conversation_stream',
						reason,
						block_type: typeof payload.blockType === 'string' ? payload.blockType : 'unknown',
						session_status: typeof payload.sessionStatus === 'string' ? payload.sessionStatus : 'unknown',
						// Searchable so a mismatch can be pulled by session and joined to conversation_events in PG.
						// conversationEventId / messageSeq / blockSeq stay in `extra` (now allowlisted from scrubbing)
						// to avoid high-cardinality tags.
						session_id: typeof payload.sessionId === 'string' ? payload.sessionId : 'unknown',
					},
					extra: {
						reason,
						...payload,
					},
				})
			}
		}).pipe(Effect.as(Component.noop)),
)

// `streamingRowsActiveRef.current = hasStreamingRows` (written on each render) and the handoff effect: when the last
// streaming row went away while pinned to the bottom, tell the caller to re-anchor once.
const PublishStreamingRows = Command.make(
	'app/conversation-stream/PublishStreamingRows',
	{
		args: {
			active: Schema.Boolean,
			settling: Schema.Boolean,
			streamingRowsActiveRef: opaque<MutableRefObject<boolean>>(),
			isAtBottomRef: opaque<MutableRefObject<boolean>>(),
		},
	},
	({ active, settling, streamingRowsActiveRef, isAtBottomRef }) =>
		Effect.sync(() => {
			streamingRowsActiveRef.current = active
			return StreamingRowsContainerMessage.PublishedStreamingRows({
				shouldReanchor: settling && isAtBottomRef.current,
			})
		}),
)

// `useStickToBottomOnStreamingResize`: while the rows are drawn, a resize of the container pins the scroll container to its
// bottom (one animation frame later) if it was at the bottom.
const PinToBottomOnStreamingResize = Mount.makeStream(
	'app/conversation-stream/PinToBottomOnStreamingResize',
	{
		args: {
			scrollContainerRef: opaque<MutableRefObject<HTMLDivElement | null>>(),
			isAtBottomRef: opaque<MutableRefObject<boolean>>(),
		},
	},
	(streamingContainer: HTMLDivElement, { scrollContainerRef, isAtBottomRef }) =>
		Stream.callback<never>((_queue) =>
			Effect.acquireRelease(
				Effect.sync(() => {
					const scrollContainer = scrollContainerRef.current
					if (!scrollContainer) {
						return () => {}
					}

					let frame: number | null = null
					const pinToBottom = () => {
						frame = null
						if (!isAtBottomRef.current) {
							return
						}

						scrollContainer.scrollTop = scrollContainer.scrollHeight
						isAtBottomRef.current = true
					}

					const observer = new ResizeObserver(() => {
						if (!isAtBottomRef.current || frame !== null) {
							return
						}
						frame = window.requestAnimationFrame(pinToBottom)
					})

					observer.observe(streamingContainer)

					return () => {
						observer.disconnect()
						if (frame !== null) {
							window.cancelAnimationFrame(frame)
						}
					}
				}),
				(stop) => Effect.sync(stop),
			),
		),
)

/**
 * The streaming rows under the conversation: the assistant text and thinking blocks that have started in the stream db
 * and are not yet in the synced rows. Draws nothing while there are none (or with the setting off, or without a session id).
 * Draw it as `StreamingRowsContainer(h, { key: sessionId, props: { sessionId, sessionTaskId, scrollContainerRef,
 * isAtBottomRef, renderedConversationEventIds, savedEventIds, sessionStatus, taskId, streamingRowsActiveRef },
 * onEmit: { RequestedReanchor: () => msg, RequestedOpenArtifact: ({ artifactId }) => msg } })`.
 * Key it by the session id: the stream db and the live queries belong to one session, and the Model starts over with the key.
 * The ref objects are the caller's (this component reads `scrollContainerRef.current` when the container mounts, reads and
 * writes `isAtBottomRef.current`, and writes `streamingRowsActiveRef.current`, which it resets to false when it unmounts).
 */
export const StreamingRowsContainer = Html.component({
	name: 'StreamingRowsContainer',
	props: StreamingRowsContainerProps,
	model: StreamingRowsContainerModel,
	message: StreamingRowsContainerMessage,
	events: StreamingRowsContainerEvents,
	restore: false,
}).make({
	init: () => ({
		streamDb: null,
		dbVersion: 0,
		textStarts: noLiveQueryRead(),
		thinkingStarts: noLiveQueryRead(),
		streamedEvents: noLiveQueryRead(),
		textStops: noLiveQueryRead(),
		thinkingStops: noLiveQueryRead(),
		streamingRenderingEnabled: useSettingsStore.getState().streamingRenderingEnabled,
		hadStreamingRows: false,
		loggedAt: new Map<string, number>(),
	}),
	update: {
		ChangedStreamDb: ($, { state }) =>
			$.model.streamDb === state.db
				? $.model
				: $.evolve({ streamDb: state.db, dbVersion: (version) => version + 1 }),
		ChangedTextStarts: ($, { read }) => $.evolve({ textStarts: read }),
		ChangedThinkingStarts: ($, { read }) => $.evolve({ thinkingStarts: read }),
		ChangedStreamedEvents: ($, { read }) => $.evolve({ streamedEvents: read }),
		ChangedTextStops: ($, { read }) => $.evolve({ textStops: read }),
		ChangedThinkingStops: ($, { read }) => $.evolve({ thinkingStops: read }),
		ChangedStreamingRenderingEnabled: ($, { enabled }) => $.evolve({ streamingRenderingEnabled: enabled }),
		ChangedStreamingRows: ($, { has }) =>
			$.evolve({ hadStreamingRows: has }).run(
				PublishStreamingRows.make({
					active: has,
					settling: $.model.hadStreamingRows && !has,
					streamingRowsActiveRef: $.props.streamingRowsActiveRef,
					isAtBottomRef: $.props.isAtBottomRef,
				}),
			),
		PublishedStreamingRows: ($, { shouldReanchor }) =>
			shouldReanchor ? $.emit(StreamingRowsContainerEvents.RequestedReanchor()) : $.model,
		Ticked: ($, { now }) => {
			const blocks = streamingBlocksOf($.model, $.props)
			const checked = checkForMismatches({
				now,
				sessionId: $.props.sessionId,
				taskId: $.props.taskId,
				sessionStatus: $.props.sessionStatus,
				blocks: diagnosticBlocksOf($.model, $.props, blocks),
				loggedAt: $.model.loggedAt,
			})
			if (checked.reports.length === 0) {
				return $.model
			}
			return $.evolve({ loggedAt: checked.loggedAt }).run(LogHandoffMismatches.make({ reports: checked.reports }))
		},
		RequestedOpenArtifactStreamingRow: ($, { artifactId }) =>
			$.emit(StreamingRowsContainerEvents.RequestedOpenArtifact({ artifactId })),
	},
	subscriptions: ({ model, props }) => {
		const db = model.streamDb
		const hasStreamingRows = hasStreamingRowsOf(model, streamingBlocksOf(model, props))
		return [
			Subscription.make(
				'streaming-rendering-enabled',
				zustandStream(useSettingsStore, (state) => state.streamingRenderingEnabled).pipe(
					Stream.map((enabled) =>
						StreamingRowsContainerMessage.ChangedStreamingRenderingEnabled({ enabled }),
					),
				),
			),
			props.sessionId !== '' &&
				Subscription.make('stream-db', [props.sessionId], ([sessionId]) =>
					streamDBStream(sessionId).pipe(
						Stream.map((state) => StreamingRowsContainerMessage.ChangedStreamDb({ state })),
					),
				),
			props.sessionId !== '' &&
				db !== null &&
				Subscription.make('text-starts', [props.sessionId, model.dbVersion], ([sessionId]) =>
					inProgressTextBlocksStream(sessionId, db).pipe(
						Stream.map((read) => StreamingRowsContainerMessage.ChangedTextStarts({ read })),
					),
				),
			props.sessionId !== '' &&
				db !== null &&
				Subscription.make('thinking-starts', [props.sessionId, model.dbVersion], ([sessionId]) =>
					inProgressThinkingBlocksStream(sessionId, db).pipe(
						Stream.map((read) => StreamingRowsContainerMessage.ChangedThinkingStarts({ read })),
					),
				),
			props.sessionId !== '' &&
				db !== null &&
				Subscription.make('streamed-events', [props.sessionId, model.dbVersion], ([sessionId]) =>
					streamedEventsStream(sessionId, db).pipe(
						Stream.map((read) => StreamingRowsContainerMessage.ChangedStreamedEvents({ read })),
					),
				),
			props.sessionId !== '' &&
				db !== null &&
				Subscription.make('text-stops', [props.sessionId, model.dbVersion], ([sessionId]) =>
					textStopsStream(sessionId, db).pipe(
						Stream.map((read) => StreamingRowsContainerMessage.ChangedTextStops({ read })),
					),
				),
			props.sessionId !== '' &&
				db !== null &&
				Subscription.make('thinking-stops', [props.sessionId, model.dbVersion], ([sessionId]) =>
					thinkingStopsStream(sessionId, db).pipe(
						Stream.map((read) => StreamingRowsContainerMessage.ChangedThinkingStops({ read })),
					),
				),
			// The layout effect that publishes the flag and re-anchors at handoff ran when `hasStreamingRows` changed.
			props.sessionId !== '' &&
				Subscription.make('streaming-rows', [hasStreamingRows], ([has]) =>
					Stream.make(StreamingRowsContainerMessage.ChangedStreamingRows({ has })),
				),
			// The layout effect cleanup: the flag goes false when the component goes away.
			props.sessionId !== '' &&
				Subscription.make(
					'release-streaming-rows-flag',
					heldStream({
						hold: () => () => {
							props.streamingRowsActiveRef.current = false
						},
					}),
				),
			// `checkForMismatches()` on mount and every 10 seconds; the tick emits first at once.
			props.sessionId !== '' &&
				Subscription.make('handoff-diagnostics', [props.sessionId], () =>
					Stream.tick(HANDOFF_DIAGNOSTIC_INTERVAL).pipe(
						Stream.mapEffect(() => Clock.currentTimeMillis),
						Stream.map((now) => StreamingRowsContainerMessage.Ticked({ now })),
					),
				),
		]
	},
	view: (h, model) => {
		const props = h.props
		const db = model.streamDb
		const blocks = streamingBlocksOf(model, props)
		if (!props.sessionId || db === null || !hasStreamingRowsOf(model, blocks)) {
			return h.text('')
		}

		return h.div
			.attr('data-streaming-rows-container', 'true')
			.onMount(
				PinToBottomOnStreamingResize({
					scrollContainerRef: props.scrollContainerRef,
					isAtBottomRef: props.isAtBottomRef,
				}),
			)
			.children(
				blocks.map(({ blockType, block }) => {
					const rowProps = {
						conversationEventId: block.conversation_event_id,
						db,
						messageSeq: block.message_seq,
						blockSeq: block.block_seq,
						sessionTaskId: props.sessionTaskId,
					}
					const onEmit = {
						RequestedOpenArtifact: ({ artifactId }: { readonly artifactId: string }) =>
							StreamingRowsContainerMessage.RequestedOpenArtifactStreamingRow({ artifactId }),
					}
					return blockType === 'text'
						? StreamingTextRow(h, { key: block.conversation_event_id, props: rowProps, onEmit })
						: StreamingThinkingRow(h, { key: block.conversation_event_id, props: rowProps, onEmit })
				}),
			)
	},
})
