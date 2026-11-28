import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { VirtualList } from '@effect/ui-kit/VirtualList'
import { Effect, Schema, Stream } from 'effect'
import { ChevronDown, ChevronRight } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { opaque } from '../../effect-ui/opaque'
import { cn } from '../../lib/utils'
import { getSearchExpandedIds, type JsonArtifactSearchMatch } from './json-artifact-search'
import type { JsonTreeModelResult, JsonTreeRow } from './json-tree-model'
import { flattenVisibleRows, getDefaultExpandedIds } from './json-tree-model'

type TreeData = Extract<JsonTreeModelResult, { kind: 'model' }>
type DisplayRow =
  | { kind: 'value'; row: JsonTreeRow; visibleIndex: number }
  | { kind: 'close'; id: string; depth: number; token: string; comma: boolean }

const ROW_HEIGHT = 28
const OVERSCAN = 12
// The React version's virtualizer started from an 800x560 viewport: 20 rows and the overscan.
const INITIAL_COUNT = 32
const FOCUS_ATTEMPTS = 10
const HANDLED_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' ', 'ArrowRight', 'ArrowLeft'])
const NO_MATCHES: ReadonlyArray<JsonArtifactSearchMatch> = []

const getContainerTokens = (row: JsonTreeRow): { open: string; close: string } =>
  Array.isArray(row.value) ? { open: '[', close: ']' } : { open: '{', close: '}' }

const getCollapsedCopyBody = (row: JsonTreeRow): string => JSON.stringify(row.value, null, 2).slice(1, -1)

const getTreeLabel = (row: JsonTreeRow): string => {
  const prefix = row.key === null ? 'JSON' : `${row.key}:`
  if (row.isContainer) {
    const kind = Array.isArray(row.value) ? 'array' : 'object'
    return `${prefix} ${kind}`
  }
  return row.key === null ? row.displayValue : `${prefix} ${row.displayValue}`
}

const getAncestorRows = (data: TreeData, row: JsonTreeRow): JsonTreeRow[] => {
  const ancestors: JsonTreeRow[] = []
  let current: JsonTreeRow | undefined = row
  while (current) {
    ancestors.unshift(current)
    current = current.parentId === null ? undefined : data.rowsById.get(current.parentId)
  }
  return ancestors
}

const buildDisplayRows = (
  data: TreeData,
  visibleRows: ReadonlyArray<JsonTreeRow>,
  expandedIds: ReadonlySet<string>,
): DisplayRow[] => {
  const result: DisplayRow[] = []
  visibleRows.forEach((row, index) => {
    result.push({ kind: 'value', row, visibleIndex: index })
    const next = visibleRows[index + 1]
    const nextIds = new Set(next ? getAncestorRows(data, next).map((item) => item.id) : [])
    const openContainers = getAncestorRows(data, row).filter(
      (item) => item.isContainer && expandedIds.has(item.id) && !nextIds.has(item.id),
    )
    for (const container of openContainers.reverse()) {
      result.push({
        kind: 'close',
        id: `${container.id}:close`,
        depth: container.depth,
        token: getContainerTokens(container).close,
        comma: container.parentId !== null && container.indexInParent < container.setSize - 1,
      })
    }
  })
  return result
}

interface Derived {
  readonly expandedIds: ReadonlySet<string>
  readonly visibleRows: ReadonlyArray<JsonTreeRow>
  readonly displayRows: ReadonlyArray<DisplayRow>
  readonly keys: ReadonlyArray<string>
  readonly visibleIndexById: ReadonlyMap<string, number>
}

// What React held in `useMemo`: the flattened rows are only rebuilt when the tree, the expanded set or the matches change by identity.
const derivedCache = new WeakMap<
  TreeData,
  WeakMap<ReadonlySet<string>, WeakMap<ReadonlyArray<JsonArtifactSearchMatch>, Derived>>
>()

const derive = (
  data: TreeData,
  baseExpandedIds: ReadonlySet<string>,
  matches: ReadonlyArray<JsonArtifactSearchMatch>,
): Derived => {
  const byExpanded = derivedCache.get(data) ?? new WeakMap()
  derivedCache.set(data, byExpanded)
  const byMatches = byExpanded.get(baseExpandedIds) ?? new WeakMap()
  byExpanded.set(baseExpandedIds, byMatches)
  const cached = byMatches.get(matches)
  if (cached !== undefined) {
    return cached
  }
  const expandedIds = new Set([...baseExpandedIds, ...getSearchExpandedIds(data, [...matches])])
  const visibleRows = flattenVisibleRows(data, expandedIds)
  const displayRows = buildDisplayRows(data, visibleRows, expandedIds)
  const derived: Derived = {
    expandedIds,
    visibleRows,
    displayRows,
    keys: displayRows.map((item) => (item.kind === 'value' ? item.row.id : item.id)),
    visibleIndexById: new Map(visibleRows.map((row, index) => [row.id, index])),
  }
  byMatches.set(matches, derived)
  return derived
}

export const JsonTreeProps = Schema.Struct({
  model: opaque<TreeData>(),
  matches: Schema.optional(opaque<ReadonlyArray<JsonArtifactSearchMatch>>()),
  activeMatchIndex: Schema.optional(Schema.Number),
})

const JsonTreeModel = Schema.Struct({
  // The tree these fields belong to: a different `model` prop starts them over, as the React effect did.
  forModel: opaque<TreeData>(),
  baseExpandedIds: opaque<ReadonlySet<string>>(),
  focusedId: Schema.String,
  // A row that keyboard navigation asked to focus, until it has it.
  focusRowId: Schema.String,
  focusRequest: Schema.Number,
  // Where the last keyboard move scrolled to, and the scroll state it was made in: it holds until the match or the rows change.
  focusScroll: Schema.NullOr(Schema.Struct({ rowId: Schema.String, scrollKey: Schema.String })),
})
type JsonTreeState = typeof JsonTreeModel.Type

export const JsonTreeMessage = UiSchema.TaggedEnum({
  FocusedRow: { rowId: Schema.String },
  ClickedRow: { rowId: Schema.String },
  PressedRowKey: { rowId: Schema.String, key: Schema.String },
})

const initialState = (data: TreeData): JsonTreeState => ({
  forModel: data,
  baseExpandedIds: getDefaultExpandedIds(data),
  focusedId: data.rows[0]?.id ?? '',
  focusRowId: '',
  focusRequest: 0,
  focusScroll: null,
})

const stateFor = (model: JsonTreeState, data: TreeData): JsonTreeState =>
  model.forModel === data ? model : initialState(data)

// A focused row that a collapse hid falls back to its nearest visible ancestor, then to the first row.
const resolveFocusedId = (data: TreeData, derived: Derived, focusedId: string): string => {
  if (derived.visibleIndexById.has(focusedId)) {
    return focusedId
  }
  let candidate = data.rowsById.get(focusedId)?.parentId ?? null
  while (candidate !== null && !derived.visibleIndexById.has(candidate)) {
    candidate = data.rowsById.get(candidate)?.parentId ?? null
  }
  return candidate ?? derived.visibleRows[0]?.id ?? ''
}

const scrollKeyOf = (derived: Derived, activeMatch: JsonArtifactSearchMatch | undefined, activeMatchIndex: number) =>
  `${activeMatch === undefined ? '' : `${activeMatchIndex}:${activeMatch.rowId}`}|${derived.displayRows.length}`

const toggled = (state: JsonTreeState, id: string): JsonTreeState => {
  const next = new Set(state.baseExpandedIds)
  if (next.has(id)) {
    next.delete(id)
  } else {
    next.add(id)
  }
  return { ...state, baseExpandedIds: next }
}

const focusAt = (state: JsonTreeState, derived: Derived, index: number, scrollKey: string): JsonTreeState => {
  const row = derived.visibleRows[Math.max(0, Math.min(index, derived.visibleRows.length - 1))]
  if (row === undefined) {
    return state
  }
  return {
    ...state,
    focusedId: row.id,
    focusRowId: row.id,
    focusRequest: state.focusRequest + 1,
    focusScroll: { rowId: row.id, scrollKey },
  }
}

// Focuses the row element once the list has drawn it, a frame at a time, as the React version did in `requestAnimationFrame`.
const FocusJsonRow = Mount.make(
  'FocusJsonRow',
  { args: { rowId: Schema.String, request: Schema.Number } },
  (node: HTMLElement, _args, changes) =>
    Stream.runForEach(changes, ({ rowId }) =>
      rowId === ''
        ? Effect.void
        : Effect.callback<void>((resume) => {
            let attempts = 0
            let frame = 0
            const tryFocus = () => {
              const target = Array.from(node.querySelectorAll<HTMLElement>('[data-json-row-id]')).find(
                (element) => element.dataset.jsonRowId === rowId,
              )
              attempts += 1
              if (target !== undefined) {
                target.focus()
                resume(Effect.void)
              } else if (attempts < FOCUS_ATTEMPTS) {
                frame = requestAnimationFrame(tryFocus)
              } else {
                resume(Effect.void)
              }
            }
            frame = requestAnimationFrame(tryFocus)
            return Effect.sync(() => cancelAnimationFrame(frame))
          }),
    ).pipe(Effect.as(Component.noop)),
)

const highlighted = <Msg>(
  h: Html.H<Msg>,
  text: string,
  matches: ReadonlyArray<JsonArtifactSearchMatch>,
  active: JsonArtifactSearchMatch | undefined,
) => {
  if (matches.length === 0) {
    return [text]
  }
  const parts: Array<string | ReturnType<typeof markOf<Msg>>> = []
  let from = 0
  for (const match of matches) {
    parts.push(text.slice(from, match.start))
    parts.push(markOf(h, text, match, match === active))
    from = match.start + match.length
  }
  parts.push(text.slice(from))
  return parts
}

const markOf = <Msg>(h: Html.H<Msg>, text: string, match: JsonArtifactSearchMatch, isActive: boolean) =>
  h.mark
    .key(`${match.start}-${match.field}`)
    .attrs({ 'data-json-search-active': isActive ? 'true' : undefined })
    .class(cn('bg-warning/20 text-inherit', isActive && 'bg-warning/60 outline outline-1 outline-warning'))
    .children(text.slice(match.start, match.start + match.length))

// Props: `model` (the tree built by `buildJsonTreeModel`), `matches` and `activeMatchIndex` as the search reports them.
// Draw it as `JsonTree(h, { props: { model, matches, activeMatchIndex } })`; a different `model` starts it over.
export const JsonTree = Html.component({
  name: 'JsonTree',
  props: JsonTreeProps,
  model: JsonTreeModel,
  message: JsonTreeMessage,
}).make({
  init: ($) => initialState($.props.model),
  update: {
    FocusedRow: ($, { rowId }) => {
      const state = stateFor($.model, $.props.model)
      return { ...state, focusedId: rowId, focusRowId: state.focusRowId === rowId ? '' : state.focusRowId }
    },
    ClickedRow: ($, { rowId }) => {
      const state = stateFor($.model, $.props.model)
      return $.props.model.rowsById.get(rowId)?.isContainer === true ? toggled(state, rowId) : state
    },
    PressedRowKey: ($, { rowId, key }) => {
      const data = $.props.model
      const state = stateFor($.model, data)
      const derived = derive(data, state.baseExpandedIds, $.props.matches ?? NO_MATCHES)
      const row = data.rowsById.get(rowId)
      const index = derived.visibleIndexById.get(rowId)
      if (row === undefined || index === undefined) {
        return state
      }
      const matchIndex = $.props.activeMatchIndex ?? 0
      const scrollKey = scrollKeyOf(derived, ($.props.matches ?? NO_MATCHES)[matchIndex], matchIndex)
      const expanded = derived.expandedIds.has(rowId)
      switch (key) {
        case 'ArrowDown':
          return focusAt(state, derived, index + 1, scrollKey)
        case 'ArrowUp':
          return focusAt(state, derived, index - 1, scrollKey)
        case 'Home':
          return focusAt(state, derived, 0, scrollKey)
        case 'End':
          return focusAt(state, derived, derived.visibleRows.length - 1, scrollKey)
        case 'Enter':
        case ' ':
          return row.isContainer ? toggled(state, rowId) : state
        case 'ArrowRight':
          if (row.isContainer && !expanded) {
            return toggled(state, rowId)
          }
          return row.isContainer ? focusAt(state, derived, index + 1, scrollKey) : state
        case 'ArrowLeft':
          if (row.isContainer && expanded) {
            return toggled(state, rowId)
          }
          return row.parentId === null
            ? state
            : focusAt(state, derived, derived.visibleRows.findIndex((item) => item.id === row.parentId), scrollKey)
        default:
          return state
      }
    },
  },
  view: (h, model) => {
    const data = h.props.model
    const matches = h.props.matches ?? NO_MATCHES
    const matchIndex = h.props.activeMatchIndex ?? 0
    const state = stateFor(model, data)
    const derived = derive(data, state.baseExpandedIds, matches)
    const focusedId = resolveFocusedId(data, derived, state.focusedId)
    const activeMatch = matches[matchIndex]
    const scrollKey = scrollKeyOf(derived, activeMatch, matchIndex)
    const keyboardScroll = state.focusScroll !== null && state.focusScroll.scrollKey === scrollKey
    const scrollTo =
      keyboardScroll && state.focusScroll !== null
        ? { target: { _tag: 'Key' as const, key: state.focusScroll.rowId }, align: 'nearest' as const, id: state.focusRequest }
        : activeMatch === undefined
          ? undefined
          : { target: { _tag: 'Key' as const, key: activeMatch.rowId }, align: 'nearest' as const, id: scrollKey }

    return VirtualList(h, {
      props: {
        keys: [...derived.keys],
        itemSize: ROW_HEIGHT,
        measure: false,
        overscan: OVERSCAN,
        layout: 'absolute',
        initialCount: INITIAL_COUNT,
        scrollTo,
      },
      view: (virtualList) => {
        const valueRow = (displayRow: Extract<DisplayRow, { kind: 'value' }>, index: number) => {
          const { row } = displayRow
          const rowMatches = matches.filter((match) => match.rowId === row.id)
          const keyMatches = rowMatches.filter((match) => match.field === 'key')
          const valueMatches = rowMatches.filter((match) => match.field === 'value')
          const expanded = derived.expandedIds.has(row.id)
          return virtualList
            .item({ element: h.div.key(row.id), index })
            .attrs({
              role: 'treeitem',
              'aria-level': String(row.depth + 1),
              'aria-posinset': String(row.indexInParent + 1),
              'aria-setsize': String(row.setSize),
              'aria-expanded': row.isContainer ? String(expanded) : undefined,
              'aria-label': getTreeLabel(row),
              tabindex: focusedId === row.id ? '0' : '-1',
              'data-json-row-index': String(displayRow.visibleIndex),
              'data-json-row-id': row.id,
              'data-json-tree-label': getTreeLabel(row),
            })
            .class(
              cn(
                'group/json-child absolute left-0 top-0 flex h-7 min-w-max select-text items-center whitespace-nowrap border-l-2 border-l-transparent py-0 pr-0 pl-2 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
                row.isContainer && 'cursor-pointer hover:border-l-[var(--terminal-accent)] hover:bg-accent/10',
              ),
            )
            .style({ paddingLeft: `${8 + row.depth * 16}px` })
            .on('focusin', () => JsonTreeMessage.FocusedRow({ rowId: row.id }))
            .on('keydown', ({ key }) => (HANDLED_KEYS.has(key) ? JsonTreeMessage.PressedRowKey({ rowId: row.id, key }) : undefined), {
              preventDefault: true,
            })
            .on('click', () => (row.isContainer ? JsonTreeMessage.ClickedRow({ rowId: row.id }) : undefined))
            .children(
              row.isContainer
                ? h.button
                    .attrs({ type: 'button', tabindex: '-1', 'data-json-node-toggle': 'true', 'aria-hidden': 'true' })
                    .class(
                      'group/json-toggle mr-0.5 flex size-4 shrink-0 touch-manipulation items-center justify-center rounded text-muted-foreground group-hover/json-child:text-foreground group-focus-visible/json-child:text-foreground',
                    )
                    .children(
                      expanded
                        ? Icon(h, 'ChevronDown', ChevronDown, { class: 'size-4' })
                        : Icon(h, 'ChevronRight', ChevronRight, { class: 'size-4' }),
                    )
                : h.span.attrs({ 'aria-hidden': 'true' }).class('mr-0.5 size-4 shrink-0'),
              row.key !== null &&
                h.span
                  .class('mr-[0.5ch] font-normal text-[var(--terminal-accent)]')
                  .children(
                    highlighted(h, row.key, keyMatches, activeMatch),
                    h.span.children(':'),
                    h.span.class('sr-only').children(' '),
                  ),
              row.isContainer
                ? h.span.children(
                    getContainerTokens(row).open,
                    !expanded && [
                      h.span.class('sr-only whitespace-pre').children(getCollapsedCopyBody(row)),
                      h.span.attrs({ 'aria-hidden': 'true' }).class("text-muted-foreground after:content-['…']"),
                      getContainerTokens(row).close,
                    ],
                  )
                : h.span
                    .class(
                      cn(
                        row.rowKind === 'invalid' && 'text-error',
                        row.rowKind === 'blank' && 'italic text-muted-foreground',
                        typeof row.value === 'string' && 'text-[var(--terminal-success)]',
                        typeof row.value === 'number' && 'text-[var(--terminal-warning)]',
                        typeof row.value === 'boolean' && 'text-[var(--terminal-accent)]',
                        row.value === null && row.rowKind === 'value' && 'text-muted-foreground',
                      ),
                    )
                    .children(highlighted(h, row.displayValue, valueMatches, activeMatch)),
              (!row.isContainer || !expanded) &&
                row.parentId !== null &&
                row.indexInParent < row.setSize - 1 &&
                h.span.children(','),
              row.rowKind === 'invalid' && row.message && h.span.class('ml-3 text-xs text-muted-foreground').children(row.message),
            )
        }

        return virtualList
          .viewport(h.div)
          .attrs({ role: 'tree', 'aria-label': 'JSON' })
          // The kit makes an overflowing viewport a tab stop; the React tree had none.
          .attr('tabindex', undefined)
          .class('h-full min-h-0 w-full overflow-auto bg-transparent p-6 font-mono text-[13px] leading-5 text-foreground')
          .onMount(FocusJsonRow({ rowId: state.focusRowId, request: state.focusRequest }))
          .children(
            virtualList
              .list(h.div)
              // The kit gives its list `role="list"`; inside a tree it has no role.
              .attrs({ role: 'presentation' })
              .class('relative w-max min-w-full')
              .children(
                virtualList.items.map((index) => {
                  const displayRow = derived.displayRows[index]
                  if (displayRow === undefined) {
                    return undefined
                  }
                  if (displayRow.kind === 'close') {
                    return virtualList
                      .item({ element: h.div.key(displayRow.id), index })
                      .attrs({ 'aria-hidden': 'true' })
                      .class(
                        'absolute left-0 top-0 flex h-7 min-w-max select-text items-center whitespace-nowrap py-0 pr-0 pl-2',
                      )
                      .style({ paddingLeft: `${28 + displayRow.depth * 16}px` })
                      .children(displayRow.token, displayRow.comma && ',')
                  }
                  return valueRow(displayRow, index)
                }),
              ),
          )
      },
    })
  },
})
