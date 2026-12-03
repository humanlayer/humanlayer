import { Mount } from '@effect/ui'
import { Component } from '@effect/ui'
import { Effect, Stream } from 'effect'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'

import { opaque } from './opaque'

// The one way a port hosts a surface that stays on React by decision (the xyflow workflow graph, sonner's Toaster):
//   h.div.class('contents').onMount(MountReact({ render: () => createElement(WorkflowGraphLite, props) }))
// The render function is called again whenever the mount's args change, so pass a new function when the props change.
// Callbacks the React surface calls must reach the port through a store or a Command, not through this mount.
export const MountReact = Mount.makeStream(
  'MountReact',
  { args: { render: opaque<() => ReactNode>() } },
  (node: HTMLElement, args, changes) =>
    Stream.callback<never>(
      Effect.fnUntraced(function* () {
        const root = yield* Effect.acquireRelease(
          Effect.sync(() => createRoot(node)),
          (mounted) => Effect.sync(() => mounted.unmount()),
        )
        root.render(args.render())
        yield* Stream.runForEach(changes, ({ render }) => Effect.sync(() => root.render(render()))).pipe(
          Effect.forkScoped,
        )
      }),
    ).pipe(Stream.as(Component.noop)),
)
