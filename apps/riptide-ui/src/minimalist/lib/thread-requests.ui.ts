import { Effect, Queue, Stream } from 'effect'

import { matchShortcut } from '@/minimalist/lib/shortcuts'

import { THREAD_REQUEST, type ThreadRequest } from './thread-requests'

// `useThreadRequests(onRequest, enabled)` as a Stream of the requests: palette requests (`requestThread` in
// `./thread-requests` sends them) and ⌘Y as a fork, for as long as the Subscription is declared. Declare it only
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
