import type { TextDelta, ThinkingDelta } from '@humanlayer/streams/events'
import { Effect, Queue, Stream } from 'effect'

import type { RiptideStreamDB } from '@/collections/stream'

export const FRAME_MS = 33
// Commit cadence for revealing buffered text. Each tick is one commit (markdown
// re-render + resize + pin-to-bottom scroll + a full WebKit composite), so this is the
// main knob for streaming render cost. ~15Hz still reads as continuous typing.
export const REVEAL_TICK_MS = 66
export const DEFAULT_CHARS_PER_SECOND = 180
export const MIN_CHARS_PER_SECOND = 55
export const MAX_CHARS_PER_SECOND = 280
export const FAST_FORWARD_THRESHOLD = 1200
export const FAST_FORWARD_CHARS_PER_SECOND = 900
export const TARGET_BUFFER_MS = 900
export const MIN_TARGET_BUFFER_CHARS = 40
export const MAX_TARGET_BUFFER_CHARS = 220
export const MIN_STARVATION_MULTIPLIER = 0.45
export const STARVATION_RECOVERY_PER_FRAME = 0.006
export const HISTORICAL_INSTANT_APPEND_AGE_MS = 5000

export type QueuedDelta = Pick<
	TextDelta | ThinkingDelta,
	'delta_seq' | 'content' | 'conversation_event_id' | 'timestamp'
>
export type DeltaCollection =
	| RiptideStreamDB['collections']['textDeltas']
	| RiptideStreamDB['collections']['thinkingDeltas']

export function bufferFullnessMultiplier(bufferFullness: number): number {
	if (bufferFullness < 0.35) return 0.5
	if (bufferFullness < 0.75) return 0.72
	if (bufferFullness > 1.5) return 1.25
	return 1
}

type PendingDelta = Pick<QueuedDelta, 'content' | 'timestamp'>

// The hook's effect body: starts the reveal loop over `collection` and returns what stops it. `emit` is `setContent`.
const startSmoothReveal = (
	conversationEventId: string,
	collection: DeltaCollection,
	emit: (content: string) => void,
): (() => void) => {
	const resumeCutoffMs = Date.now()

	let displayed = ''
	let pendingText = ''
	const pendingDeltas = new Map<number, PendingDelta>()
	const seenDeltaSeqs = new Set<number>()
	let nextDeltaSeq = 0
	let tick: ReturnType<typeof setTimeout> | null = null
	let lastFrameTime: number | null = null
	let lastDeltaArrivalTime: number | null = null
	let arrivalCharsPerSecond = DEFAULT_CHARS_PER_SECOND
	let starvationMultiplier = 1
	let carry = 0

	emit('')

	const enqueueDelta = (delta: QueuedDelta) => {
		if (delta.conversation_event_id !== conversationEventId) return
		if (seenDeltaSeqs.has(delta.delta_seq)) return

		if (delta.timestamp >= resumeCutoffMs) {
			const now = performance.now()
			if (lastDeltaArrivalTime !== null) {
				const elapsedSeconds = Math.max(0.05, (now - lastDeltaArrivalTime) / 1000)
				const incomingCharsPerSecond = delta.content.length / elapsedSeconds
				const clampedIncomingRate = Math.max(
					MIN_CHARS_PER_SECOND,
					Math.min(FAST_FORWARD_CHARS_PER_SECOND, incomingCharsPerSecond),
				)
				arrivalCharsPerSecond = arrivalCharsPerSecond * 0.8 + clampedIncomingRate * 0.2
			}
			lastDeltaArrivalTime = now

			if (displayed && pendingText.length === 0 && pendingDeltas.size === 0) {
				starvationMultiplier = Math.max(MIN_STARVATION_MULTIPLIER, starvationMultiplier * 0.82)
			}
		}
		seenDeltaSeqs.add(delta.delta_seq)
		pendingDeltas.set(delta.delta_seq, { content: delta.content, timestamp: delta.timestamp })
		scheduleTick()
	}

	const drainOrderedDeltas = () => {
		let displayedContentChanged = false

		while (pendingDeltas.has(nextDeltaSeq)) {
			const delta = pendingDeltas.get(nextDeltaSeq)
			pendingDeltas.delete(nextDeltaSeq)
			nextDeltaSeq += 1

			if (!delta) continue

			if (resumeCutoffMs - delta.timestamp > HISTORICAL_INSTANT_APPEND_AGE_MS) {
				displayed += delta.content
				displayedContentChanged = true
				continue
			}

			pendingText += delta.content
		}

		return displayedContentChanged
	}

	const revealTick = () => {
		tick = null
		const timestamp = performance.now()
		const displayedContentChanged = drainOrderedDeltas()
		if (displayedContentChanged) {
			emit(displayed)
		}

		const previousFrameTime = lastFrameTime ?? timestamp
		const elapsed = Math.max(FRAME_MS, timestamp - previousFrameTime)
		lastFrameTime = timestamp

		const pending = pendingText
		if (pending.length > 0) {
			const targetBufferChars = Math.max(
				MIN_TARGET_BUFFER_CHARS,
				Math.min(MAX_TARGET_BUFFER_CHARS, (arrivalCharsPerSecond * TARGET_BUFFER_MS) / 1000),
			)
			const bufferFullness = pending.length / targetBufferChars
			const adaptiveBaseRate = Math.max(
				MIN_CHARS_PER_SECOND,
				Math.min(MAX_CHARS_PER_SECOND, arrivalCharsPerSecond * 0.9 * starvationMultiplier),
			)
			const fullnessMultiplier = bufferFullnessMultiplier(bufferFullness)
			const charsPerSecond =
				pending.length > FAST_FORWARD_THRESHOLD
					? FAST_FORWARD_CHARS_PER_SECOND
					: Math.max(MIN_CHARS_PER_SECOND, adaptiveBaseRate * fullnessMultiplier)
			const exactCharsToReveal = (charsPerSecond * elapsed) / 1000 + carry
			const charsToReveal = Math.max(1, Math.floor(exactCharsToReveal))
			carry = exactCharsToReveal - charsToReveal

			displayed += pending.slice(0, charsToReveal)
			pendingText = pending.slice(charsToReveal)
			if (pendingText.length === 0 && pendingDeltas.size === 0) {
				starvationMultiplier = Math.max(MIN_STARVATION_MULTIPLIER, starvationMultiplier * 0.88)
			} else if (pendingText.length > targetBufferChars * 0.75) {
				starvationMultiplier = Math.min(1, starvationMultiplier + STARVATION_RECOVERY_PER_FRAME)
			}
			emit(displayed)
		}

		// Go idle when drained: enqueueDelta restarts the loop on the next arrival.
		if (pendingText.length > 0 || pendingDeltas.size > 0) {
			scheduleTick()
		} else {
			// Forget the last tick time so the first tick after an idle gap reveals a normal frame's worth of text.
			lastFrameTime = null
		}
	}

	const scheduleTick = () => {
		if (tick !== null) return
		tick = setTimeout(revealTick, REVEAL_TICK_MS)
	}

	const subscription = collection.subscribeChanges(
		(changes) => {
			for (const change of changes) {
				if (change.type === 'delete') continue
				// SAFETY: the text and thinking delta collections hold rows with the fields of QueuedDelta.
				enqueueDelta(change.value as QueuedDelta)
			}
		},
		{ includeInitialState: true },
	)

	return () => {
		subscription.unsubscribe()
		if (tick !== null) {
			clearTimeout(tick)
			tick = null
		}
	}
}

// `useSmoothAccumulatedContent` as a Stream of the content revealed so far: '' first, then the text as it is revealed.
// The hook's effect depended on the event id and the collection: key the Subscription on the event id (the
// collection is fixed by the db):
//   Subscription.make('smoothText', [conversationEventId], ([id]) =>
//     smoothAccumulatedTextContentStream(id, db).pipe(Stream.map((content) => Message.RevealedContent({ content }))))
// Start the Model's content at '' and reset it when the event id changes, as the hook's `setContent('')` did.
export const smoothAccumulatedContentStream = (
	conversationEventId: string,
	collection: DeltaCollection,
): Stream.Stream<string> =>
	Stream.callback<string>(
		(queue) =>
			Effect.acquireRelease(
				Effect.sync(() =>
					startSmoothReveal(conversationEventId, collection, (content) => Queue.offerUnsafe(queue, content)),
				),
				(stop) => Effect.sync(stop),
			),
		{ bufferSize: 1, strategy: 'sliding' },
	).pipe(Stream.changes)

export const smoothAccumulatedTextContentStream = (conversationEventId: string, db: RiptideStreamDB) =>
	smoothAccumulatedContentStream(conversationEventId, db.collections.textDeltas)

export const smoothAccumulatedThinkingContentStream = (conversationEventId: string, db: RiptideStreamDB) =>
	smoothAccumulatedContentStream(conversationEventId, db.collections.thinkingDeltas)
