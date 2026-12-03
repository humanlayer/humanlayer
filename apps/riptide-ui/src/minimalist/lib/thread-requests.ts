import { Effect, Queue, Stream } from 'effect'

import { matchShortcut } from '@/minimalist/lib/shortcuts'

/** What the palette can ask of the open thread. The thread owns the dialogs; others only ask. */
export type ThreadRequest = { kind: 'fork' } | { kind: 'handoff'; model: string }

export const THREAD_REQUEST = 'minimalist:thread-request'

export function requestThread(request: ThreadRequest) {
	window.dispatchEvent(new CustomEvent<ThreadRequest>(THREAD_REQUEST, { detail: request }))
}

// `useThreadRequests(onRequest, enabled)` as a Stream of the requests: palette requests (`requestThread` below sends them) and ⌘Y as a fork, for as long as the Subscription is declared. Declare it only
// while the hook was `enabled`; the key press is cancelled only then, as the hook did.
//   Subscription.make('thread-requests', threadRequestStream().pipe(Stream.map((request) => RequestedThread({ request }))))
export const threadRequestStream = (): Stream.Stream<ThreadRequest> =>
	Stream.callback<ThreadRequest>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const onKey = (event: KeyboardEvent) => {
					if (event.defaultPrevented || matchShortcut(event)?.id !== 'fork') {
						return
					}
					event.preventDefault()
					Queue.offerUnsafe(queue, { kind: 'fork' })
				}
				const onEvent = (event: Event) => {
					// SAFETY: `requestThread` is the only sender of this event and always attaches a ThreadRequest.
					Queue.offerUnsafe(queue, (event as CustomEvent<ThreadRequest>).detail)
				}
				window.addEventListener('keydown', onKey)
				window.addEventListener(THREAD_REQUEST, onEvent)
				return () => {
					window.removeEventListener('keydown', onKey)
					window.removeEventListener(THREAD_REQUEST, onEvent)
				}
			}),
			(stop) => Effect.sync(stop),
		),
	)
