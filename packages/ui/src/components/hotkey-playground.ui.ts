import { Component, Mount, type View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Effect } from 'effect'
import { ChevronDown, ChevronRight } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { cn } from '../lib/utils'
import { Keycap } from './hotkey-help-modal.ui'
import {
  ARTIFACT_GHOST_WIDTHS,
  type ControlLight,
  KEY_PRESS_FLASH,
  MESSAGE_GHOST_LINES,
  NAV_ROW_GHOST_WIDTHS,
  PLAYGROUND_STEPS,
  type PlaygroundActionType,
  type PlaygroundHintToken,
  type PlaygroundState,
  STUB_FRAME,
  STUB_PANE,
  visibleNavRows,
} from './hotkey-playground'

// Keeps the focused ghost in view, as the React callback ref did when the element became focused.
const ScrollGhostIntoView = Mount.make('ui/ScrollGhostIntoView', {}, (node: HTMLElement) =>
  Effect.sync(() => node.scrollIntoView({ block: 'nearest' })).pipe(Effect.as(Component.noop)),
)

const GhostBar = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.div.class(cn('h-2 rounded-sm bg-muted-foreground/20', input?.class))

const PlaygroundHint = <Msg>(h: Html.H<Msg>, input: { readonly tokens: readonly PlaygroundHintToken[] }) =>
  h.span
    .class('flex animate-pulse flex-wrap items-center justify-center gap-1 text-center text-[11px] text-accent')
    .children(
      input.tokens.map((token, index) =>
        'text' in token
          ? h.span.key(String(index)).children(token.text)
          : h.span
              .key(String(index))
              .class('inline-flex items-center gap-0.5')
              .children(
                token.keys.map((key, keyIndex) => Keycap(h, { size: 'md' }).key(`${key}-${keyIndex}`).children(key)),
              ),
      ),
    )

/** A single D-pad key: the letter next to the arrow it stands in for. */
const DpadKey = <Msg>(
  h: Html.H<Msg>,
  input: { readonly letter: string; readonly arrow: string; readonly on: PlaygroundActionType; readonly light: ControlLight },
) => {
  const active = input.light.active === input.on
  return h.kbd
    .key(active ? String(input.light.seq) : 'idle')
    .class(
      cn(
        'flex h-9 min-w-11 items-center justify-center gap-1 rounded-none border bg-muted px-2 font-mono',
        active && KEY_PRESS_FLASH,
      ),
    )
    .children(
      h.span.class('text-sm leading-none font-medium text-foreground').children(input.letter),
      h.span.class('text-sm leading-none text-muted-foreground').children(input.arrow),
    )
}

/** h/j/k/l laid out the way they sit under your right hand. */
const KeyCross = <Msg>(h: Html.H<Msg>, input: { readonly light: ControlLight }) =>
  h.div
    .class('grid grid-cols-3 gap-1')
    .children(
      h.span.key('gap-0'),
      DpadKey(h, { letter: 'K', arrow: '↑', on: 'up', light: input.light }).key(`up-${input.light.active === 'up' ? input.light.seq : 'idle'}`),
      h.span.key('gap-1'),
      DpadKey(h, { letter: 'H', arrow: '←', on: 'collapse', light: input.light }).key(`collapse-${input.light.active === 'collapse' ? input.light.seq : 'idle'}`),
      h.span.key('gap-2'),
      DpadKey(h, { letter: 'L', arrow: '→', on: 'expand', light: input.light }).key(`expand-${input.light.active === 'expand' ? input.light.seq : 'idle'}`),
      h.span.key('gap-3'),
      DpadKey(h, { letter: 'J', arrow: '↓', on: 'down', light: input.light }).key(`down-${input.light.active === 'down' ? input.light.seq : 'idle'}`),
      h.span.key('gap-4'),
    )

/** ⇧ + a letter, lit as a chord when its focus action fires. */
const ShiftKey = <Msg>(
  h: Html.H<Msg>,
  input: { readonly letter: string; readonly on: PlaygroundActionType; readonly light: ControlLight },
) => {
  const active = input.light.active === input.on
  return h.span
    .key(active ? String(input.light.seq) : 'idle')
    .class('flex items-center gap-0.5')
    .children(
      Keycap(h, { size: 'md', class: cn(active && KEY_PRESS_FLASH) }).key('shift').children('⇧'),
      Keycap(h, { size: 'md', class: cn(active && KEY_PRESS_FLASH) }).key('letter').children(input.letter),
    )
}

/** A standalone keycap that lights when its action fires. */
const PressKeycap = <Msg>(
  h: Html.H<Msg>,
  input: { readonly label: string; readonly on: PlaygroundActionType; readonly light: ControlLight },
) => {
  const active = input.light.active === input.on
  return Keycap(h, { size: 'md', class: cn(active && KEY_PRESS_FLASH) })
    .key(active ? String(input.light.seq) : 'idle')
    .children(input.label)
}

/** The three panes with the shifted key that jumps focus to each side. */
const FocusStub = <Msg>(h: Html.H<Msg>, input: { readonly light: ControlLight }) =>
  h.span
    .class(STUB_FRAME)
    .children(
      h.span
        .key('left')
        .class(cn(STUB_PANE, 'w-16'))
        .children(ShiftKey(h, { letter: 'H', on: 'focusLeft', light: input.light })),
      h.span.key('mid').class(cn(STUB_PANE, 'w-10 bg-accent/20')),
      h.span
        .key('right')
        .class(cn(STUB_PANE, 'w-16'))
        .children(ShiftKey(h, { letter: 'L', on: 'focusRight', light: input.light })),
    )

/** Same stub, with the key that hides/restores the pane it acts on. */
const SidebarStub = <Msg>(h: Html.H<Msg>, input: { readonly light: ControlLight }) =>
  h.span
    .class(STUB_FRAME)
    .children(
      h.span.key('nav').class(cn(STUB_PANE, 'w-4')),
      h.span.key('main').class(cn(STUB_PANE, 'w-14')),
      h.span
        .key('side')
        .class('flex h-full w-12 items-center justify-center rounded-xs border border-dashed border-border')
        .children(PressKeycap(h, { label: 'S', on: 'toggleSidebar', light: input.light })),
    )

const LegendCell = <Msg>(h: Html.H<Msg>, input: { readonly label: string; readonly children: View.Input<Msg> }) =>
  h.div
    .class('flex flex-col items-center gap-2')
    .children(
      input.children,
      h.span.class('text-[9px] tracking-wide text-muted-foreground uppercase').children(input.label),
    )

const LegendDivider = <Msg>(h: Html.H<Msg>) =>
  h.span.attrs({ 'aria-hidden': 'true' }).class('h-14 w-px shrink-0 self-center bg-border')

/**
 * Controller-style legend for the playground: movement as a D-pad cross, and
 * the modifier keys shown on a stub of the layout they act on. Keys light up as
 * the matching action fires so pressing a hotkey is visibly acknowledged.
 */
export const PlaygroundControls = <Msg>(h: Html.H<Msg>, input: { readonly state: PlaygroundState }) => {
  const light: ControlLight = { active: input.state.lastAction, seq: input.state.actionSeq }
  return h.div
    .class('flex flex-wrap items-center justify-center gap-x-6 gap-y-4 px-2 pt-1 pb-4')
    .children(
      LegendCell(h, { label: 'move', children: KeyCross(h, { light }) }).key('move'),
      LegendDivider(h).key('d0'),
      LegendCell(h, { label: 'focus pane', children: FocusStub(h, { light }) }).key('focus'),
      LegendDivider(h).key('d1'),
      LegendCell(h, { label: 'toggle sidebar', children: SidebarStub(h, { light }) }).key('sidebar'),
      LegendDivider(h).key('d2'),
      LegendCell(h, {
        label: 'session input',
        children: h.span
          .class('flex h-14 flex-col justify-center gap-1.5 text-[10px] text-muted-foreground')
          .children(
            h.span
              .key('focus')
              .class('flex items-center gap-1.5')
              .children(PressKeycap(h, { label: '⏎', on: 'enter', light }), h.span.children('focus')),
            h.span
              .key('blur')
              .class('flex items-center gap-1.5')
              .children(PressKeycap(h, { label: 'esc', on: 'escape', light }), h.span.children('blur')),
          ),
      }).key('input'),
    )
}

const PlaygroundLeftNav = <Msg>(h: Html.H<Msg>, input: { readonly state: PlaygroundState }) => {
  const { state } = input
  const rows = visibleNavRows(state.expandedNavRow)
  return h.div
    .class(
      cn(
        'flex w-40 shrink-0 flex-col gap-1 overflow-y-auto p-2 transition-colors',
        state.area === 'PLAYGROUND_LEFT_NAV' && 'bg-accent/20',
      ),
    )
    .children(
      GhostBar(h, { class: 'mb-1.5 w-12 opacity-70' }).key('title'),
      rows.map((row, index) => {
        const focused = state.area === 'PLAYGROUND_LEFT_NAV' && state.navIndex === index
        const element = h.div
          .key(row.kind === 'task' ? `task-${row.row}` : `session-${row.parent}-${row.child}`)
          .class(
            cn(
              'flex items-center gap-1.5 rounded-sm px-1.5 py-1 transition-colors',
              row.kind === 'session' && 'ml-3',
              focused ? 'bg-accent/30' : 'bg-accent/10',
            ),
          )
        return (focused ? element.onMount(ScrollGhostIntoView()) : element).children(
          row.kind === 'task'
            ? state.expandedNavRow === row.row
              ? Icon(h, 'ChevronDown', ChevronDown, { class: 'size-3 shrink-0 text-muted-foreground' })
              : Icon(h, 'ChevronRight', ChevronRight, { class: 'size-3 shrink-0 text-muted-foreground' })
            : undefined,
          GhostBar(h, { class: row.kind === 'task' ? NAV_ROW_GHOST_WIDTHS[row.row] : 'w-12' }),
        )
      }),
    )
}

const PlaygroundMain = <Msg>(h: Html.H<Msg>, input: { readonly state: PlaygroundState }) => {
  const { state } = input
  return h.div
    .class(
      cn('flex min-w-0 flex-1 flex-col transition-colors', state.area === 'PLAYGROUND_MAIN' && 'bg-accent/20'),
    )
    .children(
      h.div.key('messages').class('min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2').children(
        MESSAGE_GHOST_LINES.map((lines, index) => {
          const focused = state.area === 'PLAYGROUND_MAIN' && state.mainIndex === index
          const element = h.div
            .key(String(index))
            .class(
              cn('space-y-1.5 rounded-sm px-2 py-1.5 transition-colors', focused ? 'bg-accent/30' : 'bg-accent/10'),
            )
          return (focused ? element.onMount(ScrollGhostIntoView()) : element).children(
            lines.map((width, lineIndex) => GhostBar(h, { class: width }).key(String(lineIndex))),
          )
        }),
      ),
      h.div
        .key('input')
        .class('p-2 pt-0')
        .children(
          h.div
            .class(
              cn(
                'flex h-9 items-center gap-1.5 rounded-sm px-2 transition-colors',
                state.inputFocused ? 'bg-accent/30' : 'bg-accent/10',
              ),
            )
            .children(
              state.inputFocused && h.span.key('caret').class('h-3.5 w-px animate-pulse bg-foreground'),
              GhostBar(h, { class: 'w-24 opacity-70' }).key('bar'),
            ),
        ),
    )
}

const PlaygroundArtifactViewer = <Msg>(h: Html.H<Msg>, input: { readonly state: PlaygroundState }) => {
  const { state } = input
  return h.div
    .class(
      cn(
        'flex w-48 shrink-0 flex-col transition-colors',
        state.area === 'PLAYGROUND_RIGHT_PANE' && 'bg-accent/20',
      ),
    )
    .children(
      h.div
        .key('title')
        .class('flex items-center gap-1.5 px-2 py-1.5')
        .children(GhostBar(h, { class: 'w-16 opacity-70' })),
      h.div.key('lines').class('min-h-0 flex-1 overflow-y-auto py-1').children(
        ARTIFACT_GHOST_WIDTHS.map((width, index) => {
          const focused = state.area === 'PLAYGROUND_RIGHT_PANE' && state.artifactLine === index
          const element = h.div
            .key(String(index))
            .class(
              cn(
                'border-l-2 border-transparent px-2 py-1 transition-colors',
                focused && 'border-accent bg-accent/20',
              ),
            )
          return (focused ? element.onMount(ScrollGhostIntoView()) : element).children(GhostBar(h, { class: width }))
        }),
      ),
    )
}

export const HotkeyPlaygroundFrame = <Msg>(h: Html.H<Msg>, input: { readonly state: PlaygroundState }) => {
  const { state } = input
  return h.div
    .class('hidden h-80 flex-col overflow-hidden border bg-background md:flex')
    .children(
      h.div
        .key('panes')
        .attrs({ 'aria-hidden': 'true' })
        .class('flex min-h-0 flex-1')
        .children(
          PlaygroundLeftNav(h, { state }).key('nav'),
          PlaygroundMain(h, { state }).key('main'),
          !state.sidebarCollapsed && PlaygroundArtifactViewer(h, { state }).key('viewer'),
        ),
      h.div
        .key('footer')
        .class('relative flex min-h-9 items-center justify-center bg-muted/30 py-1.5 pr-20 pl-3')
        .children(
          PlaygroundHint(h, { tokens: PLAYGROUND_STEPS[state.step]?.hint ?? [] }).key('hint'),
          // Keyed by restartCount so each `r` press replays the one-shot accent blink.
          h.span
            .key(`restart-${state.restartCount}`)
            .class(
              cn(
                'absolute right-3 flex shrink-0 items-center gap-1.5 text-[10px] text-muted-foreground [&_kbd]:text-inherit',
                state.restartCount > 0 && 'animate-hotkey-playground-blink',
              ),
            )
            .children(Keycap(h).key('r').children('R'), h.span.key('label').children('restart')),
        ),
    )
}
