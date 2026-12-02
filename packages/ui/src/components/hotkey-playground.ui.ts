import { Component, Mount, type View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Effect } from 'effect'
import { ChevronDown, ChevronRight } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { cn } from '../lib/utils'
import { Keycap } from './hotkey-help-modal.ui'

/**
 * Interactive hotkeys-guide playground: a generic ghost of the session page
 * (left nav / conversation stream / artifact viewer) driven by a pure reducer.
 *
 * The frame deliberately ghosts the *shape* of the real layout without cloning
 * its components. When the real layout evolves, update the ghost to match its
 * new shape. Sources of truth for the semantics mirrored here:
 * - layout: apps/riptide-ui/src/routes/_app/sessions/$sessionId.tsx
 * - left nav keys: apps/riptide-ui/src/hooks/useLeftNavHotkeys.ts
 * - stream keys: apps/riptide-ui/src/components/conversation-stream/hooks/useConversationNavigation.ts
 * - artifact keys: packages/ui/src/artifact-viewer-v2/controller/useArtifactController.ts
 * - focus areas: apps/riptide-ui/src/hooks/stores/focusStore.ts
 */

// PLAYGROUND_-prefixed on purpose: playground focus is not app focus.
export type PlaygroundArea = 'PLAYGROUND_LEFT_NAV' | 'PLAYGROUND_MAIN' | 'PLAYGROUND_RIGHT_PANE'

export type PlaygroundState = {
  area: PlaygroundArea
  mainIndex: number
  inputFocused: boolean
  navIndex: number
  expandedNavRow: number | null
  artifactLine: number
  sidebarCollapsed: boolean
  step: number
  /** How many times `r` restarted the tutorial; keys the restart-control blink. */
  restartCount: number
  /** The last key action that actually did something, for the controls light-up. */
  lastAction: PlaygroundActionType | null
  /** Bumps on every effective keypress so a repeat of the same key re-flashes. */
  actionSeq: number
}

export type PlaygroundActionType = PlaygroundAction['type']

export type PlaygroundAction =
  | { type: 'down' }
  | { type: 'up' }
  | { type: 'expand' }
  | { type: 'collapse' }
  | { type: 'focusLeft' }
  | { type: 'focusRight' }
  | { type: 'enter' }
  | { type: 'escape' }
  | { type: 'toggleSidebar' }
  | { type: 'restart' }
  // Pristine reset (modal close) — unlike 'restart', it never triggers the blink.
  | { type: 'reset' }

export const PLAYGROUND_MAIN_MESSAGE_COUNT = 8
export const PLAYGROUND_ARTIFACT_LINE_COUNT = 12
const NAV_TOP_ROW_COUNT = 5
const NAV_CHILD_COUNT = 2

export const initialPlaygroundState: PlaygroundState = {
  area: 'PLAYGROUND_MAIN',
  mainIndex: 0,
  inputFocused: false,
  navIndex: 0,
  expandedNavRow: null,
  artifactLine: 0,
  sidebarCollapsed: false,
  step: 0,
  restartCount: 0,
  lastAction: null,
  actionSeq: 0,
}

type NavRowDescriptor = { kind: 'task'; row: number } | { kind: 'session'; parent: number; child: number }

export function visibleNavRows(expandedNavRow: number | null): NavRowDescriptor[] {
  const rows: NavRowDescriptor[] = []
  for (let row = 0; row < NAV_TOP_ROW_COUNT; row++) {
    rows.push({ kind: 'task', row })
    if (row === expandedNavRow) {
      for (let child = 0; child < NAV_CHILD_COUNT; child++) {
        rows.push({ kind: 'session', parent: row, child })
      }
    }
  }
  return rows
}

const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), max)

function applyAction(state: PlaygroundState, action: PlaygroundAction): PlaygroundState {
  // A pristine reset (modal close) always applies, even mid-input.
  if (action.type === 'reset') return initialPlaygroundState

  // Mirrors the app's editable guard: while the input owns focus, only escape
  // acts — `r` and friends would just type into a real input.
  if (state.inputFocused) {
    if (action.type === 'escape') return { ...state, inputFocused: false }
    return state
  }

  switch (action.type) {
    case 'focusLeft': {
      if (state.area === 'PLAYGROUND_RIGHT_PANE') return { ...state, area: 'PLAYGROUND_MAIN' }
      if (state.area === 'PLAYGROUND_MAIN') return { ...state, area: 'PLAYGROUND_LEFT_NAV' }
      return state
    }
    case 'focusRight': {
      if (state.area === 'PLAYGROUND_LEFT_NAV') return { ...state, area: 'PLAYGROUND_MAIN' }
      if (state.area === 'PLAYGROUND_MAIN' && !state.sidebarCollapsed) {
        return { ...state, area: 'PLAYGROUND_RIGHT_PANE' }
      }
      return state
    }
    case 'toggleSidebar': {
      const sidebarCollapsed = !state.sidebarCollapsed
      // Opening the sidebar focuses it; closing it drops focus back to MAIN.
      const area = sidebarCollapsed ? 'PLAYGROUND_MAIN' : 'PLAYGROUND_RIGHT_PANE'
      return { ...state, sidebarCollapsed, area }
    }
    case 'down':
    case 'up': {
      const delta = action.type === 'down' ? 1 : -1
      if (state.area === 'PLAYGROUND_MAIN') {
        return { ...state, mainIndex: clamp(state.mainIndex + delta, PLAYGROUND_MAIN_MESSAGE_COUNT - 1) }
      }
      if (state.area === 'PLAYGROUND_LEFT_NAV') {
        const rowCount = visibleNavRows(state.expandedNavRow).length
        return { ...state, navIndex: clamp(state.navIndex + delta, rowCount - 1) }
      }
      return { ...state, artifactLine: clamp(state.artifactLine + delta, PLAYGROUND_ARTIFACT_LINE_COUNT - 1) }
    }
    case 'expand': {
      if (state.area !== 'PLAYGROUND_LEFT_NAV') return state
      const focused = visibleNavRows(state.expandedNavRow)[state.navIndex]
      if (focused?.kind !== 'task' || state.expandedNavRow === focused.row) return state
      // Expanding a different row collapses the previous one, like the task tree.
      const navIndex = visibleNavRows(focused.row).findIndex(
        (row) => row.kind === 'task' && row.row === focused.row,
      )
      return { ...state, expandedNavRow: focused.row, navIndex }
    }
    case 'collapse': {
      if (state.area !== 'PLAYGROUND_LEFT_NAV' || state.expandedNavRow === null) return state
      const focused = visibleNavRows(state.expandedNavRow)[state.navIndex]
      const onExpandedRow = focused?.kind === 'task' && focused.row === state.expandedNavRow
      const onChild = focused?.kind === 'session'
      if (!onExpandedRow && !onChild) return state
      return { ...state, expandedNavRow: null, navIndex: state.expandedNavRow }
    }
    case 'enter': {
      if (state.area === 'PLAYGROUND_MAIN') return { ...state, inputFocused: true }
      return state
    }
    case 'escape': {
      if (state.area !== 'PLAYGROUND_MAIN') return { ...state, area: 'PLAYGROUND_MAIN' }
      return state
    }
    case 'restart':
      return { ...initialPlaygroundState, restartCount: state.restartCount + 1 }
  }
}

/**
 * Whether the playground should swallow Escape instead of letting the dialog
 * close. Only the fake session input traps Escape (it mirrors a real textarea
 * where Escape blurs) — everywhere else Escape closes the guide as usual.
 */
export function playgroundConsumesEscape(state: PlaygroundState): boolean {
  return state.inputFocused
}

export type PlaygroundHintToken = { readonly text: string } | { readonly keys: readonly string[] }

export type PlaygroundStep = {
  readonly hint: readonly PlaygroundHintToken[]
  readonly advances?: (prev: PlaygroundState, next: PlaygroundState, action: PlaygroundAction) => boolean
}

const text = (value: string): PlaygroundHintToken => ({ text: value })
const keys = (...value: string[]): PlaygroundHintToken => ({ keys: value })

const movedIn =
  (area: PlaygroundArea) => (prev: PlaygroundState, _next: PlaygroundState, action: PlaygroundAction) =>
    (action.type === 'down' || action.type === 'up') && prev.area === area && !prev.inputFocused

const enteredArea = (area: PlaygroundArea) => (prev: PlaygroundState, next: PlaygroundState) =>
  prev.area !== area && next.area === area

export const PLAYGROUND_STEPS: readonly PlaygroundStep[] = [
  {
    hint: [text('use'), keys('J'), text('or'), keys('↓'), text('to scroll down')],
    advances: (prev, _next, action) =>
      action.type === 'down' && prev.area === 'PLAYGROUND_MAIN' && !prev.inputFocused,
  },
  {
    hint: [text('use'), keys('K'), text('or'), keys('↑'), text('to scroll up')],
    advances: (prev, _next, action) =>
      action.type === 'up' && prev.area === 'PLAYGROUND_MAIN' && !prev.inputFocused,
  },
  {
    hint: [text('use'), keys('Enter'), text('to focus the session input')],
    advances: (prev, next) => !prev.inputFocused && next.inputFocused,
  },
  {
    hint: [text('use'), keys('Esc'), text('to clear the focus')],
    advances: (prev, next) => prev.inputFocused && !next.inputFocused,
  },
  {
    hint: [keys('J'), text('/'), keys('K'), text('to scroll more')],
    advances: movedIn('PLAYGROUND_MAIN'),
  },
  {
    hint: [text('use'), keys('⇧', 'H'), text('or'), keys('⇧', '←'), text('to focus the left nav')],
    advances: enteredArea('PLAYGROUND_LEFT_NAV'),
  },
  {
    hint: [keys('J'), text('/'), keys('K'), text('to scroll the left nav')],
    advances: movedIn('PLAYGROUND_LEFT_NAV'),
  },
  {
    hint: [keys('L'), text('to expand an item')],
    advances: (prev, next) => prev.expandedNavRow === null && next.expandedNavRow !== null,
  },
  {
    hint: [keys('H'), text('to contract an item')],
    advances: (prev, next) => prev.expandedNavRow !== null && next.expandedNavRow === null,
  },
  {
    hint: [keys('⇧', 'L'), text('or'), keys('⇧', '→'), text('to defocus the left nav')],
    advances: (prev, next) => prev.area === 'PLAYGROUND_LEFT_NAV' && next.area === 'PLAYGROUND_MAIN',
  },
  {
    hint: [keys('⇧', 'L'), text('or'), keys('⇧', '→'), text('to focus the artifact viewer')],
    advances: enteredArea('PLAYGROUND_RIGHT_PANE'),
  },
  {
    hint: [keys('J'), text('/'), keys('K'), text('to scroll the artifact content')],
    advances: movedIn('PLAYGROUND_RIGHT_PANE'),
  },
  {
    hint: [keys('⇧', 'H'), text('to focus the main content')],
    advances: (prev, next) => prev.area === 'PLAYGROUND_RIGHT_PANE' && next.area === 'PLAYGROUND_MAIN',
  },
  {
    hint: [keys('S'), text('to hide the sidebar')],
    advances: (prev, next) => !prev.sidebarCollapsed && next.sidebarCollapsed,
  },
  {
    hint: [keys('S'), text('to bring the sidebar back')],
    advances: (prev, next) => prev.sidebarCollapsed && !next.sidebarCollapsed,
  },
  {
    hint: [
      text("that's it! you can get back to this tutorial at any time with"),
      keys('⇧', '?'),
    ],
  },
]

export function playgroundReducer(state: PlaygroundState, action: PlaygroundAction): PlaygroundState {
  // restart/reset return a pristine tutorial and never light a control.
  if (action.type === 'restart' || action.type === 'reset') return applyAction(state, action)
  const next = applyAction(state, action)
  // Swallowed / true no-op (same reference): don't record a keypress.
  if (next === state) return state
  const advanced = PLAYGROUND_STEPS[state.step]?.advances?.(state, next, action)
  return {
    ...next,
    step: advanced ? state.step + 1 : next.step,
    lastAction: action.type,
    actionSeq: state.actionSeq + 1,
  }
}

/**
 * Pure key→action mapping shared by the wired hotkey hook and the Storybook
 * ShellDemo so key semantics stay single-sourced.
 */
export function playgroundActionForKeyEvent(event: {
  key: string
  shiftKey: boolean
  metaKey?: boolean
  ctrlKey?: boolean
  altKey?: boolean
}): PlaygroundAction | null {
  if (event.metaKey || event.ctrlKey || event.altKey) return null
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
  if (event.shiftKey) {
    switch (key) {
      case 'h':
      case 'ArrowLeft':
        return { type: 'focusLeft' }
      case 'l':
      case 'ArrowRight':
        return { type: 'focusRight' }
      case 's':
        return { type: 'toggleSidebar' }
      default:
        return null
    }
  }
  switch (key) {
    case 'j':
    case 'ArrowDown':
      return { type: 'down' }
    case 'k':
    case 'ArrowUp':
      return { type: 'up' }
    case 'l':
    case 'ArrowRight':
      return { type: 'expand' }
    case 'h':
    case 'ArrowLeft':
      return { type: 'collapse' }
    case 'Enter':
      return { type: 'enter' }
    case 'Escape':
      return { type: 'escape' }
    case 's':
      return { type: 'toggleSidebar' }
    case 'r':
      return { type: 'restart' }
    default:
      return null
  }
}

// --- Presentation -----------------------------------------------------------

export const NAV_ROW_GHOST_WIDTHS = ['w-16', 'w-20', 'w-14', 'w-24', 'w-16'] as const
export const MESSAGE_GHOST_LINES: readonly (readonly string[])[] = [
  ['w-3/4', 'w-1/2'],
  ['w-full', 'w-5/6', 'w-2/3'],
  ['w-2/3'],
  ['w-full', 'w-3/4'],
  ['w-5/6', 'w-1/2', 'w-2/3'],
  ['w-1/2'],
  ['w-full', 'w-2/3'],
  ['w-3/4', 'w-5/6', 'w-1/2'],
]
export const ARTIFACT_GHOST_WIDTHS = [
  'w-1/2',
  'w-full',
  'w-11/12',
  'w-4/5',
  'w-2/3',
  'w-full',
  'w-5/6',
  'w-3/4',
  'w-11/12',
  'w-2/3',
  'w-4/5',
  'w-1/2',
] as const

// Which action lights which control, and the sequence that re-fires the flash.
export type ControlLight = { active: PlaygroundActionType | null; seq: number }
export const KEY_PRESS_FLASH = 'animate-hotkey-key-press'

export const STUB_FRAME = 'flex h-14 items-center gap-1 rounded-sm border border-border/60 bg-background p-1'
export const STUB_PANE = 'flex h-full items-center justify-center rounded-xs bg-accent/10'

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
