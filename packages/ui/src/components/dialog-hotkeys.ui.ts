import type { HotkeysScopeContextType } from '@humanlayer/react-hotkeys-hook'
import { Effect, Queue, Stream } from 'effect'

import { bridgeKey, bridgeStream, hasBridge } from '../effect-ui/bridge'

// The same key the app publishes (`HotkeyScopesBridge` in riptide-ui's bridge-keys.ts): a bridge key is its name.
const HotkeyScopesBridge = bridgeKey<HotkeysScopeContextType>('app/hotkeyScopes')

// react-hotkeys-hook's context with no provider: every scope is active.
const NO_PROVIDER_SCOPES: readonly string[] = ['*']

// `useHotkeys(key, handler, { enableOnFormTags: true, scopes })` for the confirm dialogs: `mod+enter`, `escape` or a bare key.
// The handler's `preventDefault()` and `stopPropagation()` are done here, as the dialogs always did both.
// Declare the Subscription only while the hook was enabled.
//   props.open && Subscription.make('escape', [scope], ([scope]) => dialogHotkeyStream({ key: 'escape', scope }).pipe(Stream.map(() => PressedEscape())))
export const dialogHotkeyStream = (input: {
  readonly key: string
  readonly mod?: boolean | undefined
  readonly scope?: string | undefined
}): Stream.Stream<void> => {
  const active = Stream.suspend(() =>
    hasBridge(HotkeyScopesBridge)
      ? bridgeStream(HotkeyScopesBridge).pipe(Stream.map((context) => context.activeScopes))
      : Stream.make(NO_PROVIDER_SCOPES),
  )
  return active.pipe(
    Stream.changes,
    Stream.switchMap((activeScopes) => {
      const scoped = input.scope !== undefined
      const inScope = !scoped || activeScopes.includes('*') || activeScopes.includes(input.scope ?? '')
      if (activeScopes.length === 0 && scoped) {
        return Stream.never
      }
      if (!inScope) {
        return Stream.never
      }
      return Stream.callback<void>((queue) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            const onKeyDown = (event: KeyboardEvent) => {
              const target = event.target
              if (target instanceof HTMLElement && target.isContentEditable) {
                return
              }
              const modifiers =
                input.mod === true
                  ? (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey
                  : !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
              if (!modifiers || event.key.toLowerCase() !== input.key) {
                return
              }
              event.preventDefault()
              event.stopPropagation()
              Queue.offerUnsafe(queue, undefined)
            }
            document.addEventListener('keydown', onKeyDown)
            return () => document.removeEventListener('keydown', onKeyDown)
          }),
          (stop) => Effect.sync(stop),
        ),
      )
    }),
  )
}
