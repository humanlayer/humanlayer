import type { Component, View } from '@effect/ui'
import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'

import { cn } from '../lib/utils'

// Port of react-resizable-panels 4.12 (`Group`, `Panel`, `Separator`). The library has no vanilla core, so the layout maths is ported here as pure functions over the Model (`ResizablePanelGroup`'s `update`), and the DOM work (measuring, pointer dragging with a hit area around each separator, the cursor, F6) is one Mount on the group element.
// Not ported: a hit area on a panel edge with no separator between, `disableDoubleClick`, the saved-layout helper `useDefaultLayout`, and a panel with no `id` (every panel here has one).

const PanelSize = Schema.Union([Schema.Number, Schema.String])
const Orientation = Schema.Literals(['horizontal', 'vertical'])
const Layout = Schema.Record(Schema.String, Schema.Number)
type Layout = typeof Layout.Type

export const ResizablePanelConfig = Schema.Struct({
  id: Schema.String,
  defaultSize: Schema.optional(PanelSize),
  minSize: Schema.optional(PanelSize),
  maxSize: Schema.optional(PanelSize),
  collapsible: Schema.optional(Schema.Boolean),
  collapsedSize: Schema.optional(PanelSize),
  disabled: Schema.optional(Schema.Boolean),
  groupResizeBehavior: Schema.optional(Schema.Literals(['preserve-relative-size', 'preserve-pixel-size'])),
  // Report `ResizedPanel` when this panel's element changes size (React's `onResize`).
  reportsResize: Schema.optional(Schema.Boolean),
})
export type ResizablePanelConfig = typeof ResizablePanelConfig.Type

// React's imperative handles, as a request. `token` names the request: send each one with a new token, and clear it when `HandledCommand` reports it (a remounted group runs a token it has not handled).
// `collapse` and `expand` are `panelRef.collapse()` and `expand()`, `resize` is `panelRef.resize(size)`, `setLayout` is `groupRef.setLayout(layout)`.
export const ResizableCommand = Schema.Struct({
  token: Schema.String,
  action: Schema.Literals(['collapse', 'expand', 'resize', 'setLayout']),
  panel: Schema.optional(Schema.String),
  size: Schema.optional(PanelSize),
  layout: Schema.optional(Layout),
})

export const ResizablePanelGroupProps = Schema.Struct({
  id: Schema.optional(Schema.String),
  orientation: Schema.optional(Orientation),
  disabled: Schema.optional(Schema.Boolean),
  disableCursor: Schema.optional(Schema.Boolean),
  defaultLayout: Schema.optional(Layout),
  // The panels in DOM order: the group cannot read them from its children.
  panels: Schema.Array(ResizablePanelConfig),
  command: Schema.optional(ResizableCommand),
})

const Constraint = Schema.Struct({
  panelId: Schema.String,
  collapsedSize: Schema.Number,
  collapsible: Schema.Boolean,
  defaultSize: Schema.optional(Schema.Number),
  disabled: Schema.optional(Schema.Boolean),
  minSize: Schema.Number,
  maxSize: Schema.Number,
  groupResizeBehavior: Schema.optional(Schema.Literals(['preserve-relative-size', 'preserve-pixel-size'])),
})
type Constraint = typeof Constraint.Type

const ResizableModel = Schema.Struct({
  // The panel ids the layout is for, joined by a comma. Empty until the first measure.
  registered: Schema.String,
  groupSize: Schema.Number,
  // The group has no size yet (hidden): the layout is the defaults until it has.
  deferred: Schema.Boolean,
  constraints: Schema.Array(Constraint),
  layout: Layout,
  layouts: Schema.Record(Schema.String, Layout),
  expandedSizes: Layout,
  expandToSizes: Layout,
  dragStart: Schema.NullOr(Layout),
  dragging: Schema.NullOr(Schema.String),
  hovered: Schema.NullOr(Schema.String),
  focused: Schema.NullOr(Schema.String),
  reportedChanging: Schema.NullOr(Layout),
  reportedSettled: Schema.NullOr(Layout),
})
type ResizableModel = typeof ResizableModel.Type

export const ResizableMessage = UiSchema.TaggedEnum({
  ChangedGroupSize: { groupSize: Schema.Number, constraints: Schema.Array(Constraint) },
  PressedSeparator: { after: Schema.String },
  MovedPointer: { delta: Schema.Number },
  ReleasedPointer: {},
  EnteredSeparator: { after: Schema.String },
  LeftSeparators: {},
  FocusedSeparator: { after: Schema.String },
  BlurredSeparator: { after: Schema.String },
  PressedSeparatorKey: { after: Schema.String, key: Schema.String },
  ResizedPanelElement: { panel: Schema.String, inPixels: Schema.Number },
  RequestedPanelChange: {
    token: Schema.NullOr(Schema.String),
    action: Schema.Literals(['collapse', 'expand', 'resize', 'setLayout']),
    panel: Schema.NullOr(Schema.String),
    percent: Schema.NullOr(Schema.Number),
    layout: Schema.NullOr(Layout),
  },
})
type ResizableMessage = typeof ResizableMessage.Type

// `ChangedLayout` is React's `onLayoutChange` (every change, a drag's each move included). `SettledLayout` is `onLayoutChanged` (after a drag ends or any other change).
export const ResizableEvents = UiSchema.TaggedEnum({
  ChangedLayout: { layout: Layout },
  SettledLayout: { layout: Layout, isUserInteraction: Schema.Boolean },
  ResizedPanel: { panel: Schema.String, asPercentage: Schema.Number, inPixels: Schema.Number, collapsed: Schema.Boolean },
  HandledCommand: { token: Schema.String },
})
type ResizableEvents = typeof ResizableEvents.Type

// ---------------------------------------------------------------------------
// Layout maths: the library's, over arrays of percentages in panel order
// ---------------------------------------------------------------------------

type Trigger = 'imperative-api' | 'keyboard' | 'mouse-or-touch'

const round = (value: number) => parseFloat(value.toFixed(3))
const near = (a: number, b: number, tolerance = 0) => Math.abs(round(a) - round(b)) <= tolerance
const compare = (a: number, b: number) => (near(a, b) ? 0 : a > b ? 1 : -1)
const sum = (values: ReadonlyArray<number>) => values.reduce((total, value) => total + value, 0)

const sameLayout = (a: Layout | null, b: Layout) => {
  if (a === null) {
    return false
  }
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => key in b && compare(a[key] ?? 0, b[key] ?? 0) === 0)
}

const sizesOf = (constraints: ReadonlyArray<Constraint>, layout: Layout) => constraints.map((c) => layout[c.panelId] ?? 0)
const layoutOf = (constraints: ReadonlyArray<Constraint>, sizes: ReadonlyArray<number>): Layout =>
  Object.fromEntries(constraints.map((c, index) => [c.panelId, sizes[index] ?? 0]))

const clampSize = (input: {
  readonly override: boolean
  readonly constraint: Constraint | undefined
  readonly prevSize: number
  readonly size: number
}) => {
  const { override, constraint, prevSize } = input
  if (constraint === undefined || (constraint.disabled === true && !override)) {
    return prevSize
  }
  const { collapsedSize, collapsible, maxSize, minSize } = constraint
  let size = input.size
  if (compare(size, minSize) < 0) {
    if (collapsible) {
      size = compare(size, (collapsedSize + minSize) / 2) < 0 ? collapsedSize : minSize
    } else {
      size = minSize
    }
  }
  return round(Math.min(maxSize, size))
}

const adjustByDelta = (input: {
  readonly delta: number
  readonly initial: ReadonlyArray<number>
  readonly constraints: ReadonlyArray<Constraint>
  readonly pivot: readonly [number, number]
  readonly prev: ReadonlyArray<number>
  readonly trigger: Trigger
}): ReadonlyArray<number> => {
  const { initial, constraints, pivot, prev, trigger } = input
  let delta = input.delta
  if (near(delta, 0)) {
    return initial
  }
  const override = trigger === 'imperative-api'
  const next = [...initial]
  const [first, second] = pivot
  let moved = 0

  const startOf = (index: number) => {
    const constraint = constraints[index]
    return { constraint, size: initial[index] ?? 0 }
  }
  if (trigger === 'keyboard') {
    const shrinking = startOf(delta < 0 ? second : first)
    if (shrinking.constraint?.collapsible === true && near(shrinking.size, shrinking.constraint.collapsedSize)) {
      const gap = shrinking.constraint.minSize - shrinking.size
      if (compare(gap, Math.abs(delta)) > 0) {
        delta = delta < 0 ? 0 - gap : gap
      }
    }
    const growing = startOf(delta < 0 ? first : second)
    if (growing.constraint?.collapsible === true && near(growing.size, growing.constraint.minSize)) {
      const gap = growing.size - growing.constraint.collapsedSize
      if (compare(gap, Math.abs(delta)) > 0) {
        delta = delta < 0 ? 0 - gap : gap
      }
    }
  } else {
    const { constraint, size } = startOf(delta < 0 ? second : first)
    if (constraint?.collapsible === true && compare(size, constraint.minSize) < 0) {
      const gap = constraint.minSize - constraint.collapsedSize
      if (delta > 0) {
        if (compare(size + delta, constraint.minSize) < 0) {
          delta = compare(delta, gap / 2) <= 0 ? 0 : gap
        }
      } else if (compare(size - delta, constraint.minSize) < 0) {
        delta = compare(100 + delta, 100 - gap / 2) > 0 ? 0 : -gap
      }
    }
  }

  {
    const step = delta < 0 ? 1 : -1
    let index = delta < 0 ? second : first
    let room = 0
    do {
      const size = initial[index] ?? 0
      room += clampSize({ override, constraint: constraints[index], prevSize: size, size: 100 }) - size
      index += step
    } while (index >= 0 && index < constraints.length)
    const limited = Math.min(Math.abs(delta), Math.abs(room))
    delta = delta < 0 ? 0 - limited : limited
  }

  {
    let index = delta < 0 ? first : second
    while (index >= 0 && index < constraints.length) {
      const wanted = Math.abs(delta) - Math.abs(moved)
      const size = initial[index] ?? 0
      const clamped = clampSize({ override, constraint: constraints[index], prevSize: size, size: size - wanted })
      if (!near(size, clamped)) {
        moved += size - clamped
        next[index] = clamped
        if (moved.toFixed(3).localeCompare(Math.abs(delta).toFixed(3), undefined, { numeric: true }) >= 0) {
          break
        }
      }
      index += delta < 0 ? -1 : 1
    }
  }

  if (prev.length === next.length && prev.every((size, index) => size === next[index])) {
    return prev
  }

  {
    const index = delta < 0 ? second : first
    const size = initial[index] ?? 0
    const wanted = size + moved
    const clamped = clampSize({ override, constraint: constraints[index], prevSize: size, size: wanted })
    next[index] = clamped
    if (!near(clamped, wanted)) {
      let remainder = wanted - clamped
      let cursor = delta < 0 ? second : first
      while (cursor >= 0 && cursor < constraints.length) {
        const current = next[cursor] ?? 0
        const adjusted = clampSize({
          override,
          constraint: constraints[cursor],
          prevSize: current,
          size: current + remainder,
        })
        if (!near(current, adjusted)) {
          remainder -= adjusted - current
          next[cursor] = adjusted
        }
        if (near(remainder, 0)) {
          break
        }
        cursor += delta > 0 ? -1 : 1
      }
    }
  }

  if (!near(sum(next), 100, 0.1)) {
    return prev
  }
  return next
}

// Scales a layout to 100 and clamps each panel, handing the difference to the next panel that can take it.
const validate = (sizes: ReadonlyArray<number>, constraints: ReadonlyArray<Constraint>): ReadonlyArray<number> => {
  const out = [...sizes]
  const total = sum(out)
  if (!near(total, 100) && out.length > 0) {
    for (let index = 0; index < constraints.length; index++) {
      out[index] = (100 / total) * (sizes[index] ?? 0)
    }
  }
  let excess = 0
  for (let index = 0; index < constraints.length; index++) {
    const before = sizes[index] ?? 0
    const wanted = out[index] ?? 0
    const clamped = clampSize({ override: true, constraint: constraints[index], prevSize: before, size: wanted })
    if (wanted !== clamped) {
      excess += wanted - clamped
      out[index] = clamped
    }
  }
  if (!near(excess, 0)) {
    for (let index = 0; index < constraints.length; index++) {
      const before = out[index] ?? 0
      const clamped = clampSize({ override: true, constraint: constraints[index], prevSize: before, size: before + excess })
      if (before !== clamped) {
        excess -= clamped - before
        out[index] = clamped
        if (near(excess, 0)) {
          break
        }
      }
    }
  }
  return out
}

const validateLayout = (layout: Layout, constraints: ReadonlyArray<Constraint>): Layout =>
  layoutOf(constraints, validate(sizesOf(constraints, layout), constraints))

const defaultsOf = (constraints: ReadonlyArray<Constraint>): Layout => {
  const withDefault = constraints.filter((c) => c.defaultSize !== undefined)
  const total = sum(withDefault.map((c) => round(c.defaultSize ?? 0)))
  const rest = constraints.length - withDefault.length
  const share = rest === 0 ? 0 : round((100 - total) / rest)
  return Object.fromEntries(constraints.map((c) => [c.panelId, c.defaultSize === undefined ? share : round(c.defaultSize)]))
}

// A group that changed size keeps its `preserve-pixel-size` panels' pixels and shares the rest.
const afterGroupResize = (
  constraints: ReadonlyArray<Constraint>,
  layout: Layout,
  prevGroupSize: number,
  nextGroupSize: number,
): Layout => {
  if (prevGroupSize <= 0 || nextGroupSize <= 0 || prevGroupSize === nextGroupSize) {
    return layout
  }
  const fixed = new Map<string, number>()
  const flexible: Array<string> = []
  let fixedTotal = 0
  let flexibleTotal = 0
  for (const c of constraints) {
    const size = layout[c.panelId] ?? 0
    if (c.groupResizeBehavior === 'preserve-pixel-size') {
      const kept = round(((size / 100) * prevGroupSize) / nextGroupSize * 100)
      fixed.set(c.panelId, kept)
      fixedTotal += kept
    } else {
      flexible.push(c.panelId)
      flexibleTotal += size
    }
  }
  if (fixed.size === 0 || flexible.length === 0) {
    return layout
  }
  const remaining = 100 - fixedTotal
  const out = new Map<string, number>(Object.entries(layout))
  fixed.forEach((size, id) => out.set(id, size))
  for (const id of flexible) {
    out.set(id, flexibleTotal > 0 ? round(((layout[id] ?? 0) / flexibleTotal) * remaining) : round(remaining / flexible.length))
  }
  return Object.fromEntries(out)
}

// ---------------------------------------------------------------------------
// The component
// ---------------------------------------------------------------------------

type Up = Component.Update<
  ResizableModel,
  ResizableMessage,
  ResizableEvents,
  typeof ResizablePanelGroupProps.Type
>

const initialModel: ResizableModel = {
  registered: '',
  groupSize: 0,
  deferred: false,
  constraints: [],
  layout: {},
  layouts: {},
  expandedSizes: {},
  expandToSizes: {},
  dragStart: null,
  dragging: null,
  hovered: null,
  focused: null,
  reportedChanging: null,
  reportedSettled: null,
}

// Stores a layout and says what it tells the parent: `ChangedLayout` for every change, `SettledLayout` unless a drag is going on (the library's group-change listener).
const publish = ($: Up, model: ResizableModel, previous: ResizableModel | null, isUserInteraction: boolean) => {
  if (model.deferred || model.constraints.length === 0) {
    return $.set(model)
  }
  const expandedSizes = { ...model.expandedSizes }
  for (const c of model.constraints) {
    if (c.collapsible && previous !== null) {
      const now = near(c.collapsedSize, model.layout[c.panelId] ?? 0)
      const before = near(c.collapsedSize, previous.layout[c.panelId] ?? 0)
      if (now && !before) {
        expandedSizes[c.panelId] = previous.layout[c.panelId] ?? 0
      }
    }
  }
  const events: Array<ResizableEvents> = []
  let reportedChanging = model.reportedChanging
  let reportedSettled = model.reportedSettled
  if (!sameLayout(reportedChanging, model.layout)) {
    reportedChanging = model.layout
    events.push(ResizableEvents.ChangedLayout({ layout: model.layout }))
  }
  if (model.dragging === null && !sameLayout(reportedSettled, model.layout)) {
    reportedSettled = model.layout
    events.push(ResizableEvents.SettledLayout({ layout: model.layout, isUserInteraction }))
  }
  return $.set({
    ...model,
    layouts: { ...model.layouts, [model.registered]: model.layout },
    expandedSizes,
    reportedChanging,
    reportedSettled,
  }).emit(...events)
}

const changedGroupSize = ($: Up, groupSize: number, constraints: ReadonlyArray<Constraint>) => {
  const { model } = $
  const registered = constraints.map((c) => c.panelId).join(',')
  if (registered !== model.registered) {
    const known = $.props.defaultLayout
    const ids = new Set(constraints.map((c) => c.panelId))
    const given =
      known !== undefined && Object.keys(known).length === ids.size && Object.keys(known).every((id) => ids.has(id))
        ? known
        : undefined
    const start = model.layouts[registered] ?? given ?? defaultsOf(constraints)
    const layout = validateLayout(start, constraints)
    return publish(
      $,
      { ...model, registered, groupSize, constraints, layout, deferred: groupSize === 0 },
      null,
      false,
    )
  }
  if (groupSize === 0) {
    return $.model
  }
  const base = model.deferred ? defaultsOf(constraints) : model.layout
  const layout = validateLayout(afterGroupResize(constraints, base, model.groupSize, groupSize), constraints)
  const unchanged =
    !model.deferred &&
    sameLayout(model.layout, layout) &&
    model.groupSize === groupSize &&
    JSON.stringify(model.constraints) === JSON.stringify(constraints)
  if (unchanged) {
    return $.model
  }
  return publish($, { ...model, groupSize, constraints, layout, deferred: false }, model, false)
}

const indexOfAfter = (model: ResizableModel, after: string) => model.constraints.findIndex((c) => c.panelId === after)

const keyDelta = (key: string, orientation: 'horizontal' | 'vertical') => {
  const horizontal = orientation === 'horizontal'
  switch (key) {
    case 'ArrowLeft':
      return horizontal ? -5 : 0
    case 'ArrowRight':
      return horizontal ? 5 : 0
    case 'ArrowUp':
      return horizontal ? 0 : -5
    case 'ArrowDown':
      return horizontal ? 0 : 5
    case 'Home':
      return -100
    case 'End':
      return 100
    default:
      return 0
  }
}

const pressedKey = ($: Up, after: string, key: string) => {
  const { model } = $
  const index = indexOfAfter(model, after)
  const first = model.constraints[index]
  if (index < 0 || model.constraints.length < 2 || first === undefined || $.props.disabled === true) {
    return model
  }
  let delta = keyDelta(key, $.props.orientation ?? 'horizontal')
  if (key === 'Enter' && first.collapsible) {
    const size = model.layout[first.panelId] ?? 0
    const target = first.collapsedSize === size ? (model.expandedSizes[first.panelId] ?? first.minSize) : first.collapsedSize
    delta = target - size
  }
  if (delta === 0) {
    return model
  }
  const sizes = sizesOf(model.constraints, model.layout)
  const adjusted = adjustByDelta({
    delta,
    initial: sizes,
    constraints: model.constraints,
    pivot: [index, index + 1],
    prev: sizes,
    trigger: 'keyboard',
  })
  const layout = validateLayout(layoutOf(model.constraints, adjusted), model.constraints)
  if (sameLayout(model.layout, layout)) {
    return model
  }
  return publish($, { ...model, layout }, model, true)
}

const movedPointer = ($: Up, delta: number) => {
  const { model } = $
  const index = model.dragging === null ? -1 : indexOfAfter(model, model.dragging)
  if (index < 0 || model.dragStart === null) {
    return model
  }
  const adjusted = adjustByDelta({
    delta,
    initial: sizesOf(model.constraints, model.dragStart),
    constraints: model.constraints,
    pivot: [index, index + 1],
    prev: sizesOf(model.constraints, model.layout),
    trigger: 'mouse-or-touch',
  })
  const layout = layoutOf(model.constraints, adjusted)
  if (sameLayout(model.layout, layout)) {
    return model
  }
  return publish($, { ...model, layout }, model, false)
}

// `panelRef.resize` and what `collapse` and `expand` do with it.
const resizePanel = (model: ResizableModel, panel: string, size: number): Layout | null => {
  const index = indexOfAfter(model, panel)
  const current = model.layout[panel]
  if (index < 0 || current === undefined || model.constraints.length < 2 || size === current) {
    return null
  }
  const sizes = sizesOf(model.constraints, model.layout)
  const last = index === model.constraints.length - 1
  const others = model.constraints.slice(0, index)
  const collapsedBefore = others.every((c) => c.collapsible && near(c.collapsedSize, model.layout[c.panelId] ?? 0))
  let next: Layout
  if (last && size < current && (index === 0 || collapsedBefore)) {
    next = { ...model.layout, [panel]: round(100 - sum(sizesOf(others, model.layout))) }
  } else {
    const adjusted = adjustByDelta({
      delta: last ? current - size : size - current,
      initial: sizes,
      constraints: model.constraints,
      pivot: last ? [index - 1, index] : [index, index + 1],
      prev: sizes,
      trigger: 'imperative-api',
    })
    next = layoutOf(model.constraints, adjusted)
  }
  const layout = validateLayout(next, model.constraints)
  return sameLayout(model.layout, layout) ? null : layout
}

const requestedPanelChange = (
  $: Up,
  request: Extract<ResizableMessage, { readonly _tag: 'RequestedPanelChange' }>,
) => {
  const { model } = $
  const handled = request.token === null ? [] : [ResizableEvents.HandledCommand({ token: request.token })]
  if (model.deferred || model.constraints.length === 0) {
    return $.set(model).emit(...handled)
  }
  const constraint = model.constraints.find((c) => c.panelId === request.panel)
  const current = request.panel === null ? undefined : model.layout[request.panel]
  let next: Layout | null = null
  let { expandToSizes } = model
  if (request.action === 'setLayout' && request.layout !== null) {
    const layout = validateLayout(request.layout, model.constraints)
    next = sameLayout(model.layout, layout) ? null : layout
  } else if (request.panel !== null && constraint !== undefined && current !== undefined) {
    if (request.action === 'collapse' && constraint.collapsible && current !== constraint.collapsedSize) {
      expandToSizes = { ...expandToSizes, [request.panel]: current }
      next = resizePanel(model, request.panel, constraint.collapsedSize)
    } else if (request.action === 'expand' && constraint.collapsible && current === constraint.collapsedSize) {
      const target = expandToSizes[request.panel] ?? constraint.minSize
      next = resizePanel(model, request.panel, target === 0 ? 1 : target)
    } else if (request.action === 'resize' && request.percent !== null) {
      next = resizePanel(model, request.panel, request.percent)
    }
  }
  if (next === null) {
    return $.set({ ...model, expandToSizes }).emit(...handled)
  }
  return publish($, { ...model, layout: next, expandToSizes }, model, false).emit(...handled)
}

export const ResizablePanelGroup = Html.component({
  name: 'UiResizablePanelGroup',
  props: ResizablePanelGroupProps,
  model: ResizableModel,
  message: ResizableMessage,
  events: ResizableEvents,
  restore: false,
}).make({
  init: () => initialModel,
  update: {
    ChangedGroupSize: ($, { groupSize, constraints }) => changedGroupSize($, groupSize, constraints),
    PressedSeparator: ($, { after }) =>
      $.evolve({ dragStart: $.model.layout, dragging: after, hovered: null }),
    MovedPointer: ($, { delta }) => movedPointer($, delta),
    ReleasedPointer: ($) => {
      if ($.model.dragging === null) {
        return $.model
      }
      return publish($, { ...$.model, dragging: null, dragStart: null }, $.model, true)
    },
    EnteredSeparator: ($, { after }) => $.evolve({ hovered: after }),
    LeftSeparators: ($) => $.evolve({ hovered: null }),
    FocusedSeparator: ($, { after }) => $.evolve({ focused: after }),
    BlurredSeparator: ($) => $.evolve({ focused: null }),
    PressedSeparatorKey: ($, { after, key }) => pressedKey($, after, key),
    ResizedPanelElement: ($, { panel, inPixels }) => {
      const { model } = $
      if (model.groupSize === 0) {
        return model
      }
      const constraint = model.constraints.find((c) => c.panelId === panel)
      const asPercentage = round((inPixels / model.groupSize) * 100)
      return $.set(model).emit(
        ResizableEvents.ResizedPanel({
          panel,
          asPercentage,
          inPixels,
          collapsed: constraint?.collapsible === true && near(constraint.collapsedSize, model.layout[panel] ?? asPercentage),
        }),
      )
    },
    RequestedPanelChange: ($, request) => requestedPanelChange($, request),
  },
  parts: (p, model) => {
    const { props } = p
    const orientation = props.orientation ?? 'horizontal'
    const groupId = props.id ?? p.id('resizable-group')
    const configOf = (id: string) => props.panels.find((c) => c.id === id)
    const dragging = model.dragging !== null

    const sizeOf = (id: string): Html.Style => {
      const config = configOf(id)
      const given = props.defaultLayout?.[id]
      if (model.registered !== '' && props.panels.every((c) => c.id in model.layout)) {
        return { flexGrow: String(model.layout[id] ?? 1) }
      }
      if (given !== undefined) {
        return { flexGrow: String(given) }
      }
      if (config?.defaultSize !== undefined) {
        const basis = typeof config.defaultSize === 'number' ? `${config.defaultSize}px` : config.defaultSize
        return { flexGrow: undefined, flexShrink: undefined, flexBasis: basis }
      }
      return { flexGrow: '1' }
    }

    // The library always takes the pivot [0, 1] here (the panel's index within its separator's pair), so a later separator's range is computed from the first two panels.
    const ariaOf = (after: string) => {
      const index = indexOfAfter(model, after)
      const first = model.constraints[index]
      const now = model.layout[after]
      if (first === undefined || now === undefined) {
        return { now: undefined, min: undefined, max: undefined }
      }
      const sizes = sizesOf(model.constraints, model.layout)
      const reach = (target: number) =>
        validateLayout(
          layoutOf(
            model.constraints,
            adjustByDelta({
              delta: target - now,
              initial: sizes,
              constraints: model.constraints,
              pivot: [0, 1],
              prev: sizes,
              trigger: 'mouse-or-touch',
            }),
          ),
          model.constraints,
        )[after]
      return {
        now,
        min: reach(first.collapsible ? first.collapsedSize : first.minSize),
        max: reach(first.maxSize),
      }
    }

    const root = p.part('div', (b) =>
      b
        .attrs({ 'data-group': 'true', 'data-testid': groupId, id: groupId })
        .style(groupRootStyle(orientation))
        .onMount(
          TrackResizableGroup({
            orientation,
            disabled: props.disabled === true,
            disableCursor: props.disableCursor === true,
            panels: props.panels,
            command: props.command ?? null,
          }),
        ),
    )

    const panel = p.part('div', (b, id: string, inner: { readonly style?: Html.Style | undefined }) => {
      const disabled = configOf(id)?.disabled === true
      return b
        .attrs({ 'data-disabled': disabled ? 'true' : undefined, 'data-panel': 'true', 'data-testid': id, id })
        .style({
          minHeight: '0',
          maxHeight: '100%',
          height: 'auto',
          minWidth: '0',
          maxWidth: '100%',
          width: 'auto',
          border: 'none',
          borderWidth: '0',
          padding: '0',
          margin: '0',
          display: 'flex',
          flexBasis: '0',
          flexShrink: '1',
          overflow: 'visible',
          ...sizeOf(id),
          pointerEvents: dragging ? 'none' : undefined,
          ...inner.style,
        })
    })

    const separator = p.part(
      'div',
      (b, after: string, options: { readonly id?: string | undefined; readonly disabled?: boolean | undefined }) => {
        const id = options.id ?? p.id('resizable-separator', after)
        const disabled = options.disabled === true
        const aria = ariaOf(after)
        let state = 'inactive'
        if (disabled) {
          state = 'disabled'
        } else if (model.dragging === after) {
          state = 'active'
        } else if (model.focused === after) {
          state = 'focus'
        } else if (model.hovered === after) {
          state = 'hover'
        }
        return b
          .attrs({
            'aria-controls': after,
            'aria-disabled': disabled ? 'true' : undefined,
            'aria-orientation': orientation === 'horizontal' ? 'vertical' : 'horizontal',
            'aria-valuemax': aria.max === undefined ? undefined : String(aria.max),
            'aria-valuemin': aria.min === undefined ? undefined : String(aria.min),
            'aria-valuenow': aria.now === undefined ? undefined : String(aria.now),
            'data-separator': state,
            'data-testid': id,
            id,
            role: 'separator',
            tabindex: disabled ? undefined : '0',
          })
          .style({
            flexBasis: 'auto',
            cursor: disabled && props.disableCursor !== true ? 'not-allowed' : undefined,
            flexGrow: '0',
            flexShrink: '0',
            touchAction: 'none',
          })
          .on('focus', ResizableMessage.FocusedSeparator({ after }))
          .on('blur', ResizableMessage.BlurredSeparator({ after }))
          .on('keydown', ({ key }) => (disabled ? undefined : ResizableMessage.PressedSeparatorKey({ after, key })), {
            preventDefault: true,
          })
      },
    )

    return { orientation, root, panel, separator }
  },
})

// ---------------------------------------------------------------------------
// The Mount: measuring, pointer dragging, the cursor and F6
// ---------------------------------------------------------------------------

const MountArgs = {
  orientation: Orientation,
  disabled: Schema.Boolean,
  disableCursor: Schema.Boolean,
  panels: Schema.Array(ResizablePanelConfig),
  command: Schema.NullOr(ResizableCommand),
}
type MountArgs = Schema.Struct<typeof MountArgs>['Type']

const FINE_TARGET = 10
const COARSE_TARGET = 20

const unitSize = (size: number | string): readonly [number, string] => {
  if (typeof size === 'number') {
    return [size, 'px']
  }
  const value = parseFloat(size)
  const unit = ['px', 'rem', 'em', 'vh', 'vw', '%'].find((candidate) => size.endsWith(candidate))
  return [value, unit ?? '%']
}

const toPixels = (size: number | string, groupSize: number, element: HTMLElement) => {
  const [value, unit] = unitSize(size)
  const view = element.ownerDocument.defaultView
  switch (unit) {
    case 'px':
      return value
    case 'rem':
      return value * parseFloat(getComputedStyle(element.ownerDocument.documentElement).fontSize)
    case 'em':
      return value * parseFloat(getComputedStyle(element).fontSize)
    case 'vh':
      return (value / 100) * (view?.innerHeight ?? 0)
    case 'vw':
      return (value / 100) * (view?.innerWidth ?? 0)
    default:
      return (value / 100) * groupSize
  }
}

const preferredCursor = (orientation: 'horizontal' | 'vertical', element: HTMLElement) => {
  const agent = element.ownerDocument.defaultView?.navigator.userAgent ?? ''
  const modern = agent.includes('Chrome') || agent.includes('Firefox')
  if (modern) {
    return orientation === 'horizontal' ? 'ew-resize' : 'ns-resize'
  }
  return orientation === 'horizontal' ? 'col-resize' : 'row-resize'
}

const neighbourIndex = (index: number, count: number, backwards: boolean) => {
  if (backwards) {
    return index > 0 ? index - 1 : count - 1
  }
  return index + 1 < count ? index + 1 : 0
}

interface Drag {
  readonly after: string
  readonly pointerId: number
  readonly startX: number
  readonly startY: number
  readonly size: number
  readonly separator: HTMLElement
}

const attach = (root: HTMLElement, initial: MountArgs, send: (message: ResizableMessage) => void) => {
  const doc = root.ownerDocument
  const view = doc.defaultView
  const controller = new AbortController()
  const { signal } = controller
  let args = initial
  let drag: Drag | null = null
  let hovered: string | null = null
  let lastMeasure = ''
  let lastDelta: number | null = null
  let handledToken: string | null = null
  let observedKey = ''
  const lastSizes = new Map<string, number>()
  const sheet = view !== null && 'adoptedStyleSheets' in doc ? new view.CSSStyleSheet() : null
  if (sheet !== null) {
    doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet]
  }

  const vertical = () => args.orientation === 'vertical'
  const children = () => Array.from(root.children).filter((el): el is HTMLElement => el instanceof HTMLElement)
  const panelElements = () => children().filter((el) => el.hasAttribute('data-panel'))
  const sizeOf = (el: HTMLElement) => {
    const rect = el.getBoundingClientRect()
    return vertical() ? rect.height : rect.width
  }
  const groupPixels = () => panelElements().reduce((total, el) => total + sizeOf(el), 0)
  const elementOf = (id: string) => panelElements().find((el) => el.id === id)

  const setCursor = (state: 'hover' | 'active' | null) => {
    if (sheet === null) {
      return
    }
    const rule = state === null || args.disableCursor || args.disabled
      ? null
      : `*, *:hover {cursor: ${preferredCursor(args.orientation, root)} !important; }`
    if (rule === null) {
      sheet.replaceSync('')
    } else {
      sheet.replaceSync(rule)
    }
  }

  const derive = (groupSize: number): ReadonlyArray<Constraint> =>
    args.panels.map((config) => {
      const element = elementOf(config.id)
      const percent = (size: number | string | undefined, fallback: number | undefined) =>
        size === undefined || element === undefined || groupSize === 0
          ? fallback
          : round((toPixels(size, groupSize, element) / groupSize) * 100)
      return {
        panelId: config.id,
        groupResizeBehavior: config.groupResizeBehavior,
        collapsedSize: percent(config.collapsedSize, 0) ?? 0,
        collapsible: config.collapsible === true,
        defaultSize: percent(config.defaultSize, undefined),
        disabled: config.disabled,
        minSize: percent(config.minSize, 0) ?? 0,
        maxSize: percent(config.maxSize, 100) ?? 100,
      }
    })

  const measure = () => {
    // The DOM still shows other panels than the props name: the next update measures.
    const present = panelElements().map((el) => el.id).join(',')
    if (present !== args.panels.map((config) => config.id).join(',')) {
      return
    }
    const groupSize = groupPixels()
    const constraints = derive(groupSize)
    const key = JSON.stringify([groupSize, constraints])
    if (key !== lastMeasure) {
      lastMeasure = key
      send(ResizableMessage.ChangedGroupSize({ groupSize, constraints }))
    }
  }

  const reportPanel = (element: HTMLElement) => {
    const inPixels = sizeOf(element)
    if (lastSizes.get(element.id) !== inPixels) {
      lastSizes.set(element.id, inPixels)
      send(ResizableMessage.ResizedPanelElement({ panel: element.id, inPixels }))
    }
  }

  const observer = typeof ResizeObserver === 'undefined'
    ? null
    : new ResizeObserver((entries) => {
        for (const entry of entries) {
          if (entry.target === root) {
            measure()
          } else if (entry.target instanceof HTMLElement) {
            reportPanel(entry.target)
          }
        }
      })

  const observe = () => {
    const reporting = args.panels.filter((config) => config.reportsResize === true).map((config) => config.id)
    const key = `${vertical()}:${reporting.join(',')}`
    if (key === observedKey) {
      return
    }
    observedKey = key
    observer?.disconnect()
    observer?.observe(root)
    for (const id of reporting) {
      const element = elementOf(id)
      if (element !== undefined) {
        observer?.observe(element)
      }
    }
  }

  const hitOf = (event: MouseEvent) => {
    if (args.disabled) {
      return null
    }
    const occluder = doc.elementFromPoint(event.clientX, event.clientY)
    if (occluder !== null && !root.contains(occluder) && !occluder.contains(root)) {
      return null
    }
    const minimum = view?.matchMedia?.('(pointer:coarse)').matches === true ? COARSE_TARGET : FINE_TARGET
    let previous: HTMLElement | null = null
    const all = children()
    for (const [index, element] of all.entries()) {
      if (element.hasAttribute('data-panel')) {
        previous = element
      } else if (element.hasAttribute('data-separator') && previous !== null && element.getAttribute('aria-disabled') === null) {
        const next = all.slice(index + 1).find((candidate) => candidate.hasAttribute('data-panel'))
        const rect = element.getBoundingClientRect()
        const growX = Math.max(0, minimum - rect.width) / 2
        const growY = Math.max(0, minimum - rect.height) / 2
        const inside =
          event.clientX >= rect.left - growX &&
          event.clientX <= rect.right + growX &&
          event.clientY >= rect.top - growY &&
          event.clientY <= rect.bottom + growY
        if (inside && next !== undefined) {
          return { after: previous.id, next: next.id, separator: element }
        }
      }
    }
    return null
  }

  const endDrag = () => {
    if (drag === null) {
      return
    }
    const { separator, pointerId } = drag
    drag = null
    lastDelta = null
    setCursor(null)
    if (separator.hasPointerCapture?.(pointerId) === true) {
      separator.releasePointerCapture(pointerId)
    }
    send(ResizableMessage.ReleasedPointer())
  }

  doc.addEventListener(
    'pointerdown',
    (event) => {
      if (event.defaultPrevented || (event.pointerType === 'mouse' && event.button > 0)) {
        return
      }
      const hit = hitOf(event)
      if (hit === null) {
        return
      }
      hit.separator.focus({ preventScroll: true })
      drag = {
        after: hit.after,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        size: groupPixels(),
        separator: hit.separator,
      }
      setCursor('active')
      send(ResizableMessage.PressedSeparator({ after: hit.after }))
      event.preventDefault()
    },
    { capture: true, signal },
  )

  doc.addEventListener(
    'pointermove',
    (event) => {
      if (drag !== null) {
        if (event.buttons === 0) {
          endDrag()
          return
        }
        if (drag.separator.hasPointerCapture?.(event.pointerId) !== true) {
          drag.separator.setPointerCapture?.(event.pointerId)
        }
        const travelled = vertical() ? event.clientY - drag.startY : event.clientX - drag.startX
        const delta = drag.size === 0 ? 0 : (travelled / drag.size) * 100
        if (delta !== lastDelta) {
          lastDelta = delta
          send(ResizableMessage.MovedPointer({ delta }))
        }
        return
      }
      const hit = hitOf(event)
      const next = hit === null ? null : hit.after
      if (next !== hovered) {
        hovered = next
        send(next === null ? ResizableMessage.LeftSeparators() : ResizableMessage.EnteredSeparator({ after: next }))
      }
      setCursor(hit === null ? null : 'hover')
    },
    { signal },
  )

  doc.addEventListener(
    'pointerup',
    (event) => {
      if (drag !== null) {
        endDrag()
        event.preventDefault()
      }
    },
    { capture: true, signal },
  )

  doc.addEventListener(
    'contextmenu',
    () => {
      endDrag()
    },
    { capture: true, signal },
  )

  doc.addEventListener(
    'dblclick',
    (event) => {
      if (event.defaultPrevented) {
        return
      }
      const hit = hitOf(event)
      if (hit === null) {
        return
      }
      const constraints = derive(groupPixels())
      const target = constraints.find((c) => (c.panelId === hit.after || c.panelId === hit.next) && c.defaultSize !== undefined)
      if (target?.defaultSize !== undefined) {
        send(
          ResizableMessage.RequestedPanelChange({
            token: null,
            action: 'resize',
            panel: target.panelId,
            percent: target.defaultSize,
            layout: null,
          }),
        )
        event.preventDefault()
      }
    },
    { capture: true, signal },
  )

  // F6 moves focus between the group's separators.
  root.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'F6' || !(event.target instanceof HTMLElement) || !event.target.hasAttribute('data-separator')) {
        return
      }
      const separators = children().filter((el) => el.hasAttribute('data-separator'))
      const index = separators.indexOf(event.target)
      const nextIndex = neighbourIndex(index, separators.length, event.shiftKey)
      event.preventDefault()
      separators[nextIndex]?.focus({ preventScroll: true })
    },
    { signal },
  )

  const run = (command: MountArgs['command']) => {
    if (command === null || command.token === handledToken) {
      return
    }
    handledToken = command.token
    const panel = command.panel ?? null
    const element = panel === null ? undefined : elementOf(panel)
    const percent =
      command.action === 'resize' && command.size !== undefined && element !== undefined
        ? round((toPixels(command.size, groupPixels(), element) / groupPixels()) * 100)
        : null
    send(
      ResizableMessage.RequestedPanelChange({
        token: command.token,
        action: command.action,
        panel,
        percent,
        layout: command.layout ?? null,
      }),
    )
  }

  const update = (next: MountArgs) => {
    args = next
    observe()
    measure()
    run(next.command)
  }

  update(initial)

  return {
    update,
    dispose: () => {
      controller.abort()
      observer?.disconnect()
      setCursor(null)
      if (sheet !== null) {
        doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((candidate) => candidate !== sheet)
      }
    },
  }
}

// The inline style of the group element; `ResizableGroupRoot`'s `style` input is merged over it, as React's `style` was.
const groupRootStyle = (orientation: 'horizontal' | 'vertical'): Html.Style => ({
  height: '100%',
  width: '100%',
  overflow: 'hidden',
  display: 'flex',
  flexDirection: orientation === 'horizontal' ? 'row' : 'column',
  flexWrap: 'nowrap',
  touchAction: orientation === 'horizontal' ? 'pan-y' : 'pan-x',
})

const TrackResizableGroup = Mount.makeStream(
  'TrackResizableGroup',
  { args: MountArgs },
  (root: HTMLElement, initial, changes) =>
    Stream.callback<ResizableMessage>((queue) =>
      Effect.gen(function* () {
        const attached = attach(root, initial, (message) => Queue.offerUnsafe(queue, message))
        yield* Effect.addFinalizer(() => Effect.sync(attached.dispose))
        yield* Stream.runForEach(changes, (next) => Effect.sync(() => attached.update(next))).pipe(Effect.forkScoped)
      }),
    ),
)

// ---------------------------------------------------------------------------
// shadcn's parts
// ---------------------------------------------------------------------------

interface ResizableGroupParts {
  readonly orientation: 'horizontal' | 'vertical'
  readonly root: View.Part<'div', []>
  readonly panel: View.Part<'div', [id: string, inner: { readonly style?: Html.Style | undefined }]>
  readonly separator: View.Part<
    'div',
    [after: string, options: { readonly id?: string | undefined; readonly disabled?: boolean | undefined }]
  >
}

// The group: `ResizablePanelGroup(h, { props: { panels: [...] }, onEmit, view: (group) => ResizableGroupRoot(h, group).children(...) })`.
export const ResizableGroupRoot = <Msg>(
  h: Html.H<Msg>,
  group: ResizableGroupParts,
  input?: { readonly class?: string | undefined; readonly style?: Html.Style | undefined },
) => {
  const root = group
    .root(h.div.attr('data-slot', 'resizable-panel-group'))
    .class(cn('flex h-full w-full aria-[orientation=vertical]:flex-col', input?.class))
  return input?.style === undefined ? root : root.style({ ...groupRootStyle(group.orientation), ...input.style })
}

// The panel, returning the inner element that `className`, `style` and the children belong to, as React's `Panel` does. `id` is the id in `props.panels`.
export const ResizablePanel = <Msg>(
  h: Html.H<Msg>,
  group: ResizableGroupParts,
  input: { readonly id: string; readonly class?: string | undefined; readonly style?: Html.Style | undefined },
) =>
  h.div
    .class(input.class)
    .style({
      maxHeight: '100%',
      maxWidth: '100%',
      flexGrow: '1',
      overflow: 'auto',
      ...input.style,
      touchAction: group.orientation === 'horizontal' ? 'pan-y' : 'pan-x',
    })
    .forward((inner) => group.panel(h.div.attr('data-slot', 'resizable-panel'), input.id, {}).children(inner))

// The handle after the panel `after`, between it and the next panel in `props.panels`.
export const ResizableHandle = <Msg>(
  h: Html.H<Msg>,
  group: ResizableGroupParts,
  input: {
    readonly after: string
    readonly withHandle?: boolean | undefined
    readonly class?: string | undefined
    readonly id?: string | undefined
    readonly disabled?: boolean | undefined
  },
) =>
  group
    .separator(h.div.attr('data-slot', 'resizable-handle'), input.after, { id: input.id, disabled: input.disabled })
    .class(
      cn(
        'relative flex w-4 cursor-col-resize items-center justify-center bg-transparent outline-hidden aria-[orientation=horizontal]:h-4 aria-[orientation=horizontal]:w-full aria-[orientation=horizontal]:cursor-row-resize [&[aria-orientation=horizontal]>div]:rotate-90',
        input.class,
      ),
    )
    .children(
      input.withHandle === true
        ? h.div.class(
            'z-10 flex h-8 w-1 shrink-0 rounded-none bg-muted-foreground/50 transition-[background-color] [[data-slot=resizable-handle]:hover_&]:bg-muted-foreground [[data-slot=resizable-handle]:active_&]:bg-primary',
          )
        : undefined,
    )
