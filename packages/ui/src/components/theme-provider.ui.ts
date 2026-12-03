import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'

import { announceBridge, stageBridge } from '../effect-ui/bridge'
import { opaque } from '../effect-ui/opaque'
import { ThemeBridge } from '../effect-ui/theme-bridge'

export type Theme =
  | 'solarized-dark'
  | 'solarized-light'
  | 'bubblegum'
  | 'sentry'
  | 'catppuccin'
  | 'high-contrast'
  | 'framer-dark'
  | 'framer-light'
  | 'gruvbox-dark'
  | 'gruvbox-light'
  | 'monokai'
  | 'launch'
  | 'rose-pine'
  | 'rose-pine-dawn'
  | 'rose-pine-moon'
  | 'tokyo-night'
  | 'tokyo-night-storm'
  | 'vesper'
  | 'rapture'
  | 'tactical'
  | 'neuromancer'
  | 'red-alert'
  | 'covenant'
  | 'wintermute'
  | 'dash'
  | 'wednesday'
  | 'tokyo-night-light-vscode'
  | 'poimandres-vscode'
  | 'night-owl-light-vscode'
  | 'nord-vscode'
  | 'vercel-dark-vscode'

const DEFAULT_THEME: Theme = 'rose-pine'
const DEFAULT_STORAGE_KEY = 'ui-theme'
// The host (Tauri) is told a moment after the document changes.
const REPORT_DELAY = '10 millis'

const ThemeProviderMessage = UiSchema.TaggedEnum({
  RequestedTheme: { theme: opaque<Theme>() },
  WaitedReportDelay: { theme: opaque<Theme>() },
})

export const ThemeProviderEvents = UiSchema.TaggedEnum({
  ReportedTheme: { theme: opaque<Theme>() },
})

export const ThemeProviderProps = Schema.Struct({
  defaultTheme: Schema.optional(opaque<Theme>()),
  storageKey: Schema.optional(Schema.String),
  // True when the React caller passed `onThemeChange`: the report is only declared then.
  reportsTheme: Schema.optional(Schema.Boolean),
})

// Same as `useLocalStorage`'s lazy read: a stored value wins, anything unreadable falls back.
const readStoredTheme = (storageKey: string, fallback: Theme): Theme => {
  try {
    const item = window.localStorage.getItem(storageKey)
    if (item !== null) {
      // SAFETY: the provider only ever writes a Theme under this key, as useLocalStorage assumed.
      return JSON.parse(item) as Theme
    }
  } catch (error) {
    console.error(`Error reading localStorage key "${storageKey}":`, error)
  }
  return fallback
}

const applyTheme = (storageKey: string, theme: Theme) => {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(theme))
  } catch (error) {
    console.error(`Error setting localStorage key "${storageKey}":`, error)
  }
  document.documentElement.setAttribute('data-theme', theme)
}

// `ThemeBridge` holds what `useOptionalTheme()` returned: the theme and a `setTheme` that asks the provider for a change.
const publishTheme = (theme: Theme, requests: Queue.Queue<Theme>) => {
  stageBridge(ThemeBridge, {
    theme,
    setTheme: (next) => {
      Queue.offerUnsafe(requests, next)
    },
  })
  announceBridge()
}

// The port of `ThemeProvider`'s logic, owning the theme the way the root would: the theme in its Model, the document's
// `data-theme` and local storage kept in step, and the host report sent 10ms after a change.
// Draw it as `ThemeProvider(h, { props: {...}, onEmit: { ReportedTheme: ({ theme }) => ... }, view: () => children })`.
// A reader lists `reads: { theme: ThemeProvider }` (`optional: true` for `useOptionalTheme`) and reads `h.reads.theme.theme`;
// it changes the theme with `$.send(ThemeProvider, ThemeProviderMessage.RequestedTheme({ theme }))`.
export const ThemeProvider = Html.component({
  name: 'UiThemeProvider',
  props: ThemeProviderProps,
  // `requests` carries the themes `setTheme` of the bridged value asks for.
  model: Schema.Struct({ theme: opaque<Theme>(), requests: opaque<Queue.Queue<Theme>>() }),
  message: ThemeProviderMessage,
  events: ThemeProviderEvents,
  shares: {
    value: ({ model }) => ({ theme: model.theme }),
    receives: ['RequestedTheme'],
  },
}).make({
  init: ($) => {
    const theme = readStoredTheme($.props.storageKey ?? DEFAULT_STORAGE_KEY, $.props.defaultTheme ?? DEFAULT_THEME)
    const requests = Effect.runSync(Queue.unbounded<Theme>())
    publishTheme(theme, requests)
    return $.set({ theme, requests })
  },
  update: {
    RequestedTheme: ($, { theme }) => {
      if (theme === $.model.theme) {
        return $.model
      }
      publishTheme(theme, $.model.requests)
      return $.evolve({ theme })
    },
    // A report still pending when the theme or the callback changes is dropped with its Subscription.
    WaitedReportDelay: ($, { theme }) => $.emit(ThemeProviderEvents.ReportedTheme({ theme })),
  },
  subscriptions: ({ model, props }) => [
    Subscription.make(
      'requested-theme',
      Stream.fromQueue(model.requests).pipe(Stream.map((theme) => ThemeProviderMessage.RequestedTheme({ theme }))),
    ),
    Subscription.make(
      'apply-theme',
      [model.theme, props.storageKey ?? DEFAULT_STORAGE_KEY, props.reportsTheme === true],
      ([theme, storageKey, reportsTheme]) =>
        Stream.fromEffect(Effect.sync(() => applyTheme(storageKey, theme))).pipe(
          Stream.drain,
          Stream.concat(
            reportsTheme
              ? Stream.fromEffect(
                  Effect.sleep(REPORT_DELAY).pipe(Effect.as(ThemeProviderMessage.WaitedReportDelay({ theme }))),
                )
              : Stream.empty,
          ),
        ),
    ),
  ],
})
