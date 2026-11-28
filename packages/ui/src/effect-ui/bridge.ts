import type { Stream } from 'effect'

import { storeStream } from './store'

// What React's root providers hold (auth, the API client, the router, sync collections, theme...), for the @effect/ui
// trees mounted inside the React app. React publishes into it; ports read from it. When the root is ported, the root
// port publishes instead and nothing else changes.
export interface BridgeKey<A> {
  readonly name: string
  readonly '~A'?: (value: A) => A
}

export const bridgeKey = <A>(name: string): BridgeKey<A> => ({ name })

const values = new Map<string, unknown>()
const listeners = new Set<() => void>()

// Staged while the publisher renders, so a tree mounted in the same commit reads it; announced once the commit is done.
export const stageBridge = <A>(key: BridgeKey<A>, value: A) => {
  values.set(key.name, value)
}

export const announceBridge = () => {
  listeners.forEach((changed) => changed())
}

export const hasBridge = <A>(key: BridgeKey<A>): boolean => values.has(key.name)

export const readBridge = <A>(key: BridgeKey<A>): A => {
  if (!values.has(key.name)) {
    throw new Error(
      `No bridged value for "${key.name}": nothing published it above this tree. Publish it at the root (PublishBridge), or pass it as props.`,
    )
  }
  // SAFETY: stageBridge stores under a key only a value of that key's type.
  return values.get(key.name) as A
}

const subscribe = (changed: () => void) => {
  listeners.add(changed)
  return () => {
    listeners.delete(changed)
  }
}

// The bridged value now, then after each change (compared by identity).
export const bridgeStream = <A>(key: BridgeKey<A>): Stream.Stream<A> =>
  storeStream({ subscribe, read: () => readBridge(key) })
