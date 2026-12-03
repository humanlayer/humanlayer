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

// A zustand (or vanilla zustand) store, or one slice of it. Select a primitive or a value the store keeps by reference: a selector that builds a new object emits on every store change.
export const zustandStream = <S, A = S>(
  store: { readonly subscribe: (listener: () => void) => () => void; readonly getState: () => S },
  select?: (state: S) => A,
): Stream.Stream<A> =>
  storeStream({
    subscribe: (changed) => store.subscribe(changed),
    // SAFETY: without a selector A is S.
    read: () => (select === undefined ? (store.getState() as unknown as A) : select(store.getState())),
  })
