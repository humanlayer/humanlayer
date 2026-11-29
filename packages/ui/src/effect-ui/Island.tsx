import type { Component, Renderer } from '@effect/ui'
import { BrowserHost, type Html } from '@effect/ui/html'
import { Effect, Exit, Fiber, Scope } from 'effect'
import { useId, useLayoutEffect, useRef } from 'react'

interface IslandInput<Name extends string, Props, Model, Msg, Events, Loaders> {
  readonly component: Component.Members<Name, Props, Model, Msg, Events, never, Html.Elements, Loaders>
  readonly props: Props
  readonly onEmit?: ((event: Events) => void) | undefined
  readonly islandKey?: string | undefined
}

const HOST_STYLE = { display: 'contents' } as const

// The one place React hosts an @effect/ui tree: it goes when the root itself is ported.
export function Island<Name extends string, Props, Model, Msg, Events, Loaders>({
  component,
  props,
  onEmit,
  islandKey: givenKey,
}: IslandInput<Name, Props, Model, Msg, Events, Loaders>) {
  // The root's path prefixes element ids, so two roots without a key would share ids and anchor popups to each other.
  const generatedKey = useId()
  const islandKey = givenKey ?? generatedKey
  const host = useRef<HTMLDivElement>(null)
  const root = useRef<Renderer.Root<Model, Msg, Props>>(undefined)
  const latestProps = useRef(props)
  const latestEmit = useRef(onEmit)
  latestProps.current = props
  latestEmit.current = onEmit

  useLayoutEffect(() => {
    const container = host.current
    if (container === null) {
      return
    }
    const scope = Scope.makeUnsafe()
    const mounting = Effect.runFork(
      BrowserHost.mountEffect(component, latestProps.current, container, {
        head: false,
        key: islandKey,
        onEmit: (event) => latestEmit.current?.(event),
      }).pipe(
        Scope.provide(scope),
        Effect.tap((mounted) =>
          Effect.sync(() => {
            root.current = mounted
            mounted.setProps(latestProps.current)
          }),
        ),
      ),
    )
    return () => {
      root.current = undefined
      Effect.runFork(Fiber.interrupt(mounting).pipe(Effect.andThen(Scope.close(scope, Exit.void))))
    }
  }, [component, islandKey])

  useLayoutEffect(() => {
    root.current?.setProps(props)
  })

  return <div ref={host} data-island="" style={HOST_STYLE} />
}
