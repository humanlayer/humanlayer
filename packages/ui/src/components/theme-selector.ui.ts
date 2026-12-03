import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html, HtmlCommand } from '@effect/ui/html'
import { Effect, Option, Queue, Schema, Stream } from 'effect'
import {
  Box,
  Building2,
  Cat,
  CloudLightning,
  Crosshair,
  Flower2,
  Framer,
  Gauge,
  Heart,
  Moon,
  MoonStar,
  Palette,
  RadioTower,
  ScanEye,
  Shield,
  Snowflake,
  Sun,
  Sunrise,
  Terminal,
  Zap,
  type IconNode,
} from 'lucide'

import { bridgeKey, bridgeStream, hasBridge, readBridge } from '../effect-ui/bridge'
import { Icon } from '../effect-ui/icon'
import { opaque } from '../effect-ui/opaque'
import { ThemeBridge } from '../effect-ui/theme-bridge'
import { cn } from '../lib/utils'
import { vscodeThemes } from '../vscode-themes/generated/vscode-themes.generated'
import { KeyboardShortcut } from './keyboard-shortcut.ui'
import type { Theme } from './theme-provider.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip.ui'

// The same key the app publishes (`HotkeyScopesBridge` in riptide-ui's bridge-keys.ts): a bridge key is its name.
const HotkeyScopesBridge = bridgeKey<{ readonly activeScopes: readonly string[] }>('app/hotkeyScopes')

const ButtonRef = Html.ref('ThemeSelector.button', 'button')
const ThemeItem = Html.ref('ThemeSelector.item', 'button')

type ThemeIcon = { readonly kind: 'lucide'; readonly name: string; readonly node: IconNode } | { readonly kind: 'sentry' }

interface ThemeOption {
  readonly value: Theme
  readonly label: string
  readonly icon: ThemeIcon
}

const lucideIcon = (name: string, node: IconNode): ThemeIcon => ({ kind: 'lucide', name, node })

const SENTRY_PATH =
  'M29,2.26a4.67,4.67,0,0,0-8,0L14.42,13.53A32.21,32.21,0,0,1,32.17,40.19H27.55A27.68,27.68,0,0,0,12.09,17.47L6,28a15.92,15.92,0,0,1,9.23,12.17H4.62A.76.76,0,0,1,4,39.06l2.94-5a10.74,10.74,0,0,0-3.36-1.9l-2.91,5a4.54,4.54,0,0,0,1.69,6.24A4.66,4.66,0,0,0,4.62,44H19.15a19.4,19.4,0,0,0-8-17.31l2.31-4A23.87,23.87,0,0,1,23.76,44H36.07a35.88,35.88,0,0,0-16.41-31.8l4.67-8a.77.77,0,0,1,1.05-.27c.53.29,20.29,34.77,20.66,35.17a.76.76,0,0,1-.68,1.13H40.6q.09,1.91,0,3.81h4.78A4.59,4.59,0,0,0,50,39.43a4.49,4.49,0,0,0-.62-2.28Z'

// The React file's `manualThemes` table, with lucide icon data in place of lucide-react components.
const manualThemes: readonly ThemeOption[] = [
  { value: 'solarized-dark', label: 'Solarized Dark', icon: lucideIcon('Moon', Moon) },
  { value: 'solarized-light', label: 'Solarized Light', icon: lucideIcon('Sun', Sun) },
  { value: 'bubblegum', label: 'Bubblegum', icon: lucideIcon('Heart', Heart) },
  { value: 'sentry', label: 'Sentry', icon: { kind: 'sentry' } },
  { value: 'catppuccin', label: 'Catppuccin', icon: lucideIcon('Cat', Cat) },
  { value: 'high-contrast', label: 'High Contrast', icon: lucideIcon('ScanEye', ScanEye) },
  { value: 'framer-dark', label: 'Framer Dark', icon: lucideIcon('Framer', Framer) },
  { value: 'framer-light', label: 'Framer Light', icon: lucideIcon('Framer', Framer) },
  { value: 'gruvbox-dark', label: 'Gruvbox Dark', icon: lucideIcon('Box', Box) },
  { value: 'gruvbox-light', label: 'Gruvbox Light', icon: lucideIcon('Box', Box) },
  { value: 'monokai', label: 'Monokai', icon: lucideIcon('Terminal', Terminal) },
  { value: 'launch', label: 'Launch', icon: lucideIcon('CloudLightning', CloudLightning) },
  { value: 'rose-pine', label: 'Rosé Pine', icon: lucideIcon('Flower2', Flower2) },
  { value: 'rose-pine-dawn', label: 'Rosé Pine Dawn', icon: lucideIcon('Sunrise', Sunrise) },
  { value: 'rose-pine-moon', label: 'Rosé Pine Moon', icon: lucideIcon('MoonStar', MoonStar) },
  { value: 'tokyo-night', label: 'Tokyo Night', icon: lucideIcon('Building2', Building2) },
  { value: 'tokyo-night-storm', label: 'Tokyo Night Storm', icon: lucideIcon('CloudLightning', CloudLightning) },
  { value: 'vesper', label: 'Vesper', icon: lucideIcon('Palette', Palette) },
  { value: 'rapture', label: 'Rapture', icon: lucideIcon('Zap', Zap) },
  { value: 'tactical', label: 'Tactical', icon: lucideIcon('Crosshair', Crosshair) },
  { value: 'neuromancer', label: 'Neuromancer', icon: lucideIcon('RadioTower', RadioTower) },
  { value: 'red-alert', label: 'Red Alert', icon: lucideIcon('Shield', Shield) },
  { value: 'covenant', label: 'Covenant', icon: lucideIcon('Shield', Shield) },
  { value: 'wintermute', label: 'Wintermute', icon: lucideIcon('Snowflake', Snowflake) },
  { value: 'dash', label: 'Dash', icon: lucideIcon('Gauge', Gauge) },
  { value: 'wednesday', label: 'Wednesday', icon: lucideIcon('Cat', Cat) },
]

const vscodeThemesMapped: readonly ThemeOption[] = vscodeThemes.map((t) => ({
  // SAFETY: the generated registry only lists values the Theme union names.
  value: t.value as Theme,
  label: t.label,
  icon: t.icon === 'Sun' ? lucideIcon('Sun', Sun) : lucideIcon('Moon', Moon),
}))

const retroThemeValues = new Set<Theme>(['covenant', 'neuromancer', 'rapture', 'red-alert', 'tactical', 'wintermute'])

const sortedThemes = [...manualThemes, ...vscodeThemesMapped].sort((a, b) => a.label.localeCompare(b.label))
const mainThemes = sortedThemes.filter((theme) => !retroThemeValues.has(theme.value))
const retroThemes = sortedThemes.filter((theme) => retroThemeValues.has(theme.value))
const themes = [...mainThemes, ...retroThemes]
const themeSections = [
  { label: null, themes: mainThemes },
  { label: 'Retro', themes: retroThemes },
]
const themeIndexByValue = new Map(themes.map((theme, index) => [theme.value, index]))

const indexOfTheme = (theme: Theme | undefined) => themes.findIndex((t) => t.value === theme)

const drawIcon = <Msg>(h: Html.H<Msg>, icon: ThemeIcon, className: string) =>
  icon.kind === 'sentry'
    ? h.svg
        .attrs({ xmlns: 'http://www.w3.org/2000/svg', viewBox: '0 0 50 44', 'aria-hidden': 'true' })
        .class(className)
        .children(h.path.attrs({ d: SENTRY_PATH, fill: 'currentColor' }))
    : Icon(h, icon.name, icon.node, { class: className })

const FORM_ROLES = new Set([
  'searchbox',
  'slider',
  'spinbutton',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'radio',
  'textbox',
])

// `enableOnFormTags: false` (and no contentEditable): a key typed into a field is not a hotkey.
const isTypingTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) {
    return false
  }
  const tag = target.tagName.toLowerCase()
  const role = target.getAttribute('role')?.toLowerCase()
  return (
    target.isContentEditable ||
    tag === 'input' ||
    tag === 'textarea' ||
    tag === 'select' ||
    (role !== undefined && FORM_ROLES.has(role))
  )
}

interface HotkeyChord {
  readonly code: string
  readonly alt?: boolean
}

// `useHotkeys('alt+t' | 'j, ArrowDown' | ..., handler, { enableOnFormTags: false, scopes })`: matches by `event.code` with exact modifiers, and always prevents the default.
const themeHotkeyStream = (input: { readonly chords: readonly HotkeyChord[]; readonly scope: string | undefined }) => {
  const active = Stream.suspend(() =>
    hasBridge(HotkeyScopesBridge)
      ? bridgeStream(HotkeyScopesBridge).pipe(Stream.map((context) => context.activeScopes))
      : Stream.succeed<readonly string[]>(['*']),
  )
  return active.pipe(
    Stream.changes,
    Stream.switchMap((activeScopes) => {
      const scoped = input.scope !== undefined
      const inScope = !scoped || activeScopes.includes('*') || activeScopes.includes(input.scope ?? '')
      if (!inScope || (scoped && activeScopes.length === 0)) {
        return Stream.never
      }
      return Stream.callback<void>((queue) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            const onKeyDown = (event: KeyboardEvent) => {
              if (isTypingTarget(event.target)) {
                return
              }
              const matched = input.chords.some(
                (chord) =>
                  event.code === chord.code &&
                  event.altKey === (chord.alt === true) &&
                  !event.ctrlKey &&
                  !event.metaKey &&
                  !event.shiftKey,
              )
              if (matched) {
                event.preventDefault()
                Queue.offerUnsafe(queue, undefined)
              }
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

const ThemeSelectorMessage = UiSchema.TaggedEnum({
  UpdatedTheme: { theme: opaque<Theme | undefined>() },
  ClickedButton: {},
  ClickedBackdrop: {},
  PickedTheme: { theme: opaque<Theme>() },
  EnteredTheme: { index: Schema.Number },
  PressedToggleHotkey: {},
  PressedNextHotkey: {},
  PressedPreviousHotkey: {},
  PressedEnterHotkey: {},
  PressedEscapeHotkey: {},
  MeasuredButton: { positionAbove: Schema.Boolean },
})

export const ThemeSelectorEvents = UiSchema.TaggedEnum({
  OpenChanged: { open: Schema.Boolean },
})

export const ThemeSelectorProps = Schema.Struct({
  className: Schema.optional(Schema.String),
  enableHotkeys: Schema.optional(Schema.Boolean),
  hotkeyScope: Schema.optional(Schema.String),
  showTooltip: Schema.optional(Schema.Boolean),
})

const DROPDOWN_HEIGHT = 400

const silent = () => Component.noop

// `setTheme` of the ThemeProvider context the React root publishes.
const SetTheme = Command.make('ui/SetTheme', { args: { theme: opaque<Theme>() } }, ({ theme }) =>
  Effect.sync(() => {
    if (hasBridge(ThemeBridge)) {
      readBridge(ThemeBridge)?.setTheme(theme)
    }
    return Component.noop
  }),
)

const scrollToItem = (index: number) =>
  HtmlCommand.scrollIntoView(ThemeItem.at(index), silent, { block: 'nearest', behavior: 'smooth' })

// The dropdown opens above the button when there is not room below it.
const measureButton = () =>
  HtmlCommand.measure(ButtonRef, (rect) =>
    ThemeSelectorMessage.MeasuredButton({
      positionAbove: Option.match(rect, {
        onNone: () => false,
        onSome: ({ bottom, top }) => {
          const spaceBelow = window.innerHeight - bottom
          return spaceBelow < DROPDOWN_HEIGHT && top > spaceBelow
        },
      }),
    }),
  )

// Draw it as `ThemeSelector(h, { props: { className?, enableHotkeys?, hotkeyScope?, showTooltip? }, onEmit: { OpenChanged: ({ open }) => msg } })`.
// It reads and sets the theme through `ThemeBridge`, so the React ThemeProvider (or a published provider) must be above it.
export const ThemeSelector = Html.component({
  name: 'ThemeSelector',
  props: ThemeSelectorProps,
  model: Schema.Struct({
    theme: opaque<Theme | undefined>(),
    isOpen: Schema.Boolean,
    selectedIndex: Schema.Number,
    positionAbove: Schema.Boolean,
  }),
  message: ThemeSelectorMessage,
  events: ThemeSelectorEvents,
}).make({
  init: () => ({
    theme: hasBridge(ThemeBridge) ? readBridge(ThemeBridge)?.theme : undefined,
    isOpen: false,
    selectedIndex: 0,
    positionAbove: false,
  }),
  update: {
    UpdatedTheme: ($, { theme }) => $.evolve({ theme }),
    ClickedButton: ($) => {
      const open = !$.model.isOpen
      if (!open) {
        return $.evolve({ isOpen: false }).emit(ThemeSelectorEvents.OpenChanged({ open }))
      }
      const selectedIndex = indexOfTheme($.model.theme)
      return $.evolve({ isOpen: true, selectedIndex })
        .emit(ThemeSelectorEvents.OpenChanged({ open }))
        .run(measureButton())
        .run(scrollToItem(selectedIndex))
    },
    ClickedBackdrop: ($) => $.evolve({ isOpen: false }).emit(ThemeSelectorEvents.OpenChanged({ open: false })),
    PickedTheme: ($, { theme }) =>
      $.evolve({ isOpen: false })
        .emit(ThemeSelectorEvents.OpenChanged({ open: false }))
        .run(SetTheme.make({ theme })),
    EnteredTheme: ($, { index }) =>
      $.model.isOpen ? $.evolve({ selectedIndex: index }).run(scrollToItem(index)) : $.evolve({ selectedIndex: index }),
    PressedToggleHotkey: ($) => {
      const open = !$.model.isOpen
      if (!open) {
        return $.evolve({ isOpen: false }).emit(ThemeSelectorEvents.OpenChanged({ open }))
      }
      const selectedIndex = indexOfTheme($.model.theme)
      return $.evolve({ isOpen: true, selectedIndex })
        .emit(ThemeSelectorEvents.OpenChanged({ open }))
        .run(measureButton())
        .run(scrollToItem(selectedIndex))
    },
    PressedNextHotkey: ($) => {
      const selectedIndex = ($.model.selectedIndex + 1) % themes.length
      return $.evolve({ selectedIndex }).run(scrollToItem(selectedIndex))
    },
    PressedPreviousHotkey: ($) => {
      const selectedIndex = ($.model.selectedIndex - 1 + themes.length) % themes.length
      return $.evolve({ selectedIndex }).run(scrollToItem(selectedIndex))
    },
    PressedEnterHotkey: ($) => {
      const selected = themes[$.model.selectedIndex]
      if (selected === undefined) {
        return $.model
      }
      return $.evolve({ isOpen: false })
        .emit(ThemeSelectorEvents.OpenChanged({ open: false }))
        .run(SetTheme.make({ theme: selected.value }))
    },
    PressedEscapeHotkey: ($) => $.evolve({ isOpen: false }).emit(ThemeSelectorEvents.OpenChanged({ open: false })),
    MeasuredButton: ($, { positionAbove }) => $.evolve({ positionAbove }),
  },
  subscriptions: ({ props, model }) => {
    const scope = props.hotkeyScope === undefined || props.hotkeyScope === '' ? null : props.hotkeyScope
    const gated = props.enableHotkeys === true
    const whileOpen = gated && model.isOpen
    const scopeOf = ([scopeName]: readonly [string | null]) => scopeName ?? undefined
    return [
      Subscription.make(
        'theme',
        Stream.suspend(() => (hasBridge(ThemeBridge) ? bridgeStream(ThemeBridge) : Stream.empty)).pipe(
          Stream.map((context) => ThemeSelectorMessage.UpdatedTheme({ theme: context?.theme })),
        ),
      ),
      gated &&
        Subscription.make(
          'toggle-hotkey',
          themeHotkeyStream({ chords: [{ code: 'KeyT', alt: true }], scope: undefined }).pipe(
            Stream.map(() => ThemeSelectorMessage.PressedToggleHotkey()),
          ),
        ),
      whileOpen &&
        Subscription.make('next-hotkey', [scope], (deps) =>
          themeHotkeyStream({ chords: [{ code: 'KeyJ' }, { code: 'ArrowDown' }], scope: scopeOf(deps) }).pipe(
            Stream.map(() => ThemeSelectorMessage.PressedNextHotkey()),
          ),
        ),
      whileOpen &&
        Subscription.make('previous-hotkey', [scope], (deps) =>
          themeHotkeyStream({ chords: [{ code: 'KeyK' }, { code: 'ArrowUp' }], scope: scopeOf(deps) }).pipe(
            Stream.map(() => ThemeSelectorMessage.PressedPreviousHotkey()),
          ),
        ),
      whileOpen &&
        Subscription.make('enter-hotkey', [scope], (deps) =>
          themeHotkeyStream({ chords: [{ code: 'Enter' }], scope: scopeOf(deps) }).pipe(
            Stream.map(() => ThemeSelectorMessage.PressedEnterHotkey()),
          ),
        ),
      whileOpen &&
        Subscription.make('escape-hotkey', [scope], (deps) =>
          themeHotkeyStream({ chords: [{ code: 'Escape' }], scope: scopeOf(deps) }).pipe(
            Stream.map(() => ThemeSelectorMessage.PressedEscapeHotkey()),
          ),
        ),
    ]
  },
  view: (h, model) => {
    const { className, enableHotkeys = false, showTooltip = true } = h.props
    const currentTheme = themes.find((t) => t.value === model.theme) ?? themes[0]
    const currentIcon = currentTheme?.icon ?? lucideIcon('Sun', Sun)

    const button = h.button
      .ref(ButtonRef)
      .on('click', ThemeSelectorMessage.ClickedButton())
      .class(
        cn(
          'px-1.5 py-0.5 text-xs font-mono border border-border',
          'bg-background text-foreground hover:bg-accent/10 transition-colors',
          'focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:outline-none',
          className,
        ),
      )
      .attr('aria-label', 'Select theme')

    const dropdown = model.isOpen
      ? [
          h.div.key('backdrop').class('fixed inset-0 z-10').on('click', ThemeSelectorMessage.ClickedBackdrop()),
          h.div
            .key('dropdown')
            .class(
              cn(
                'absolute right-0 z-20 min-w-48 border border-border bg-background',
                model.positionAbove ? 'bottom-full mb-1' : 'top-full mt-1',
              ),
            )
            .children(
              h.div.class('max-h-64 overflow-y-auto').children(
                themeSections.flatMap((section) => {
                  const items = section.themes.map((themeOption) => {
                    const index = themeIndexByValue.get(themeOption.value) ?? 0
                    const isSelected = model.theme === themeOption.value
                    const isHighlighted = index === model.selectedIndex
                    const stateClass = isHighlighted
                      ? 'bg-accent/20 text-accent'
                      : isSelected
                        ? 'bg-accent/10 text-accent'
                        : 'text-foreground hover:bg-accent/5'
                    return h.button
                      .key(themeOption.value)
                      .ref(ThemeItem.at(index))
                      .on('click', ThemeSelectorMessage.PickedTheme({ theme: themeOption.value }))
                      .on('mouseenter', ThemeSelectorMessage.EnteredTheme({ index }))
                      .class(
                        `w-full px-2 py-1.5 text-left text-xs font-mono transition-colors flex items-center gap-2 ${stateClass}`,
                      )
                      .children(drawIcon(h, themeOption.icon, 'w-3 h-3'), h.span.children(themeOption.label))
                  })
                  if (section.label === null) {
                    return items
                  }
                  const heading = h.div
                    .key(`section-${section.label}`)
                    .attrs({ role: 'heading', 'aria-level': '2' })
                    .class(
                      'border-t border-border px-2 py-1 text-[10px] font-mono uppercase tracking-wider text-muted-foreground',
                    )
                    .children(section.label)
                  return [heading, ...items]
                }),
              ),
            ),
        ]
      : undefined

    if (!showTooltip) {
      return h.div.class('relative').children(button.children(drawIcon(h, currentIcon, 'w-3 h-3')), dropdown)
    }
    return Tooltip(h, {
      props: {},
      view: (tooltip) =>
        h.div.class('relative').children(
          TooltipTrigger(tooltip, button).children(
            drawIcon(h, currentIcon, 'w-3 h-3'),
            TooltipContent(h, tooltip, {
              children: [
                h.p.children('Theme: ', currentTheme?.label),
                enableHotkeys ? KeyboardShortcut(h).children('⌥+T') : undefined,
              ],
            }),
          ),
          dropdown,
        ),
    })
  },
})
