import { Effect, Queue, Stream } from 'effect'

const LATEST_ONLY = 1

// A store as a Stream: its value now, then after each change. Compared by identity, as useSyncExternalStore does: a structural compare drops updates.
export const storeStream = <A>(input: {
  readonly subscribe: (changed: () => void) => () => void
  readonly read: () => A
}): Stream.Stream<A> =>
  Stream.callback<A>(
    (queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          Queue.offerUnsafe(queue, input.read())
          return input.subscribe(() => {
            Queue.offerUnsafe(queue, input.read())
          })
        }),
        (stop) => Effect.sync(stop),
      ),
    { bufferSize: LATEST_ONLY, strategy: 'sliding' },
  ).pipe(Stream.changesWith((left, right) => Object.is(left, right)))

// Something held for as long as a Subscription runs (a listener, a registration): it emits nothing.
export const heldStream = (input: { readonly hold: () => () => void }): Stream.Stream<never> =>
  Stream.callback<never>(() => Effect.acquireRelease(Effect.sync(input.hold), (release) => Effect.sync(release)))
