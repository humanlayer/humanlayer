import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html, HtmlCommand } from '@effect/ui/html'
import type { Editor } from '@tiptap/react'
import { Effect, Schema, Stream } from 'effect'

import type { ArtifactViewMode } from '../components/artifact-viewer.ui'
import type { JsonArtifactSearchHandle } from '../components/json-artifact/json-artifact-search'
import { opaque } from '../effect-ui/opaque'
import type { ArtifactRendererKind } from '../lib/file-types'
import type { SearchMatch } from './ArtifactSearchExtension'

export interface ArtifactSearchCurrentMatch {
  /** 1-based line number in raw content */
  line: number
  /** 0-based occurrence index within that line */
  occurrence: number
  /** 0-based character index of the match start within the line */
  charIndex: number
}

export function findRawMatches(
  content: string,
  query: string,
  rendererKind: ArtifactRendererKind,
): ArtifactSearchCurrentMatch[] {
  if (rendererKind !== 'raw' || !query) return []
  const lower = query.toLowerCase()
  const out: ArtifactSearchCurrentMatch[] = []
  const lines = content.split('\n')
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx]!
    const lineLower = line.toLowerCase()
    let from = 0
    let occurrence = 0
    while (from <= lineLower.length) {
      const idx = lineLower.indexOf(lower, from)
      if (idx === -1) break
      out.push({ line: lineIdx + 1, occurrence, charIndex: idx })
      from = idx + Math.max(1, query.length)
      occurrence++
    }
  }
  return out
}

export function readEditorMatchCount(editor: Editor | null): number {
  if (!editor) return 0
  const storage = editor.storage as { artifactSearch?: { matches?: SearchMatch[] } }
  return storage.artifactSearch?.matches?.length ?? 0
}

// Drive the rendered editor's active match + scroll. Read-only editor means
// setTextSelection-based scrollIntoView is unreliable, so we read DOM coords directly.
export function driveSearchIndex(
  rendererKind: ArtifactRendererKind,
  editor: Editor | null,
  structuredSearch: JsonArtifactSearchHandle | null,
  idx: number,
) {
  if (rendererKind === 'json-tree') {
    structuredSearch?.setActiveIndex(idx)
    return
  }
  if (rendererKind !== 'markdown') return
  if (!editor) return
  editor.commands.setSearchIndex(idx)
  const storage = editor.storage as { artifactSearch?: { matches?: SearchMatch[] } }
  const m = storage.artifactSearch?.matches?.[idx]
  const view = editor.view
  if (view && m) {
    try {
      const domAtPos = view.domAtPos(m.from)
      const el =
        domAtPos.node.nodeType === Node.ELEMENT_NODE
          ? (domAtPos.node as HTMLElement)
          : domAtPos.node.parentElement
      el?.scrollIntoView({ behavior: 'auto', block: 'nearest' })
    } catch {
      // Position may be invalid right after a doc change — ignore.
    }
  }
}

const SearchInput = Html.ref('ArtifactSearch.input', 'input')

const silent = () => Component.noop

const ArtifactSearchMessage = UiSchema.TaggedEnum({
  UpdatedQuery: { value: Schema.String },
  ClickedPreviousMatch: {},
  ClickedNextMatch: {},
  ClickedClose: {},
  ChangedOpen: { open: Schema.Boolean },
  ChangedSource: {},
  CompletedApplyQuery: { editorMatches: Schema.Number, navigated: Schema.Boolean },
  CompletedSyncSearch: { editorMatches: Schema.Number },
  CompletedDriveIndex: {},
})

export const ArtifactSearchEvents = UiSchema.TaggedEnum({
  // The hook's `onNavigate`: user-driven navigation that may scroll the viewer (typing, next, prev).
  Navigated: {},
  // What the bar's close button did; the caller sets `open` to false (and clears its own state).
  RequestedClose: {},
})

export const ArtifactSearchProps = Schema.Struct({
  // The hook's `isOpen`, owned by the caller: `openSearch` / `toggleSearch` become setting this to true / false.
  open: Schema.Boolean,
  content: Schema.String,
  activeTab: Schema.Literals(['rendered', 'raw', 'diff']),
  rendererKind: Schema.optional(Schema.Literals(['markdown', 'json-tree', 'raw'])),
  // `editorRef.current`, `structuredSearchRef?.current` and `contentContainerRef?.current`: pass the current values.
  editor: opaque<Editor | null>(),
  structuredSearch: Schema.optional(opaque<JsonArtifactSearchHandle | null>()),
  contentContainer: Schema.optional(opaque<HTMLElement | null>()),
  // The hook's `next()` / `prev()` called from outside the bar (find-next hotkeys): raise `id` for each request. An `id` of 0 asks for nothing.
  step: Schema.optional(Schema.Struct({ id: Schema.Number, direction: Schema.Literals(['next', 'previous']) })),
})

const ArtifactSearchModel = Schema.Struct({
  wasOpen: Schema.Boolean,
  query: Schema.String,
  currentIndex: Schema.Number,
  // The tab `currentIndex` was set for; another tab reads as 0 (the hook reset it while rendering).
  indexTab: Schema.Literals(['rendered', 'raw', 'diff']),
  // The markdown editor's or the structured view's match count, as the last Command read it.
  editorMatches: Schema.Number,
})

interface SearchTargets {
  readonly kind: ArtifactRendererKind
  readonly editor: Editor | null
  readonly structured: JsonArtifactSearchHandle | null
}

const rendererKindOf = (props: { activeTab: ArtifactViewMode; rendererKind?: ArtifactRendererKind | undefined }) =>
  props.rendererKind ?? (props.activeTab === 'rendered' ? 'markdown' : 'raw')

const targetsOf = (props: {
  activeTab: ArtifactViewMode
  rendererKind?: ArtifactRendererKind | undefined
  editor: Editor | null
  structuredSearch?: JsonArtifactSearchHandle | null | undefined
}): SearchTargets => ({
  kind: rendererKindOf(props),
  editor: props.editor,
  structured: props.structuredSearch ?? null,
})

const TargetArgs = {
  rendererKind: Schema.Literals(['markdown', 'json-tree', 'raw']),
  editor: opaque<Editor | null>(),
  structured: opaque<JsonArtifactSearchHandle | null>(),
}

const toArgs = (targets: SearchTargets) => ({
  rendererKind: targets.kind,
  editor: targets.editor,
  structured: targets.structured,
})

// `setQuery`'s imperative half: tell the editor / structured view, drive the first match, report the count.
const ApplySearchQuery = Command.make(
  'ui/ApplySearchQuery',
  { args: { ...TargetArgs, query: Schema.String } },
  ({ rendererKind, editor, structured, query }) =>
    Effect.sync(() => {
      let editorMatches = 0
      if (rendererKind === 'markdown') {
        editor?.commands.setSearchQuery(query)
        if (query) {
          driveSearchIndex(rendererKind, editor, structured, 0)
        }
        editorMatches = readEditorMatchCount(editor)
      }
      if (rendererKind === 'json-tree') {
        editorMatches = structured?.setQuery(query) ?? 0
        if (query) {
          driveSearchIndex(rendererKind, editor, structured, 0)
        }
      }
      return ArtifactSearchMessage.CompletedApplyQuery({ editorMatches, navigated: query !== '' })
    }),
)

// The hook's tab / content sync effect: re-apply or clear the editor's search for the active renderer.
const SyncSearch = Command.make(
  'ui/SyncSearch',
  { args: { ...TargetArgs, query: Schema.String } },
  ({ rendererKind, editor, structured, query }) =>
    Effect.sync(() => {
      let editorMatches = 0
      if (rendererKind === 'markdown') {
        editor?.commands.setSearchQuery(query)
        if (query) {
          driveSearchIndex(rendererKind, editor, structured, 0)
        }
        editorMatches = readEditorMatchCount(editor)
      } else if (rendererKind === 'json-tree') {
        editor?.commands.clearSearch()
        editorMatches = structured?.setQuery(query) ?? 0
        if (query) {
          driveSearchIndex(rendererKind, editor, structured, 0)
        }
      } else {
        editor?.commands.clearSearch()
        structured?.clear()
      }
      return ArtifactSearchMessage.CompletedSyncSearch({ editorMatches })
    }),
)

const DriveSearchIndex = Command.make(
  'ui/DriveSearchIndex',
  { args: { ...TargetArgs, index: Schema.Number } },
  ({ rendererKind, editor, structured, index }) =>
    Effect.sync(() => {
      driveSearchIndex(rendererKind, editor, structured, index)
      return ArtifactSearchMessage.CompletedDriveIndex()
    }),
)

// `closeSearch`'s imperative half: clear the editor and structured view, and give focus back to the artifact pane.
const CloseSearch = Command.make(
  'ui/CloseSearch',
  {
    args: {
      editor: opaque<Editor | null>(),
      structured: opaque<JsonArtifactSearchHandle | null>(),
      container: opaque<HTMLElement | null>(),
    },
  },
  ({ editor, structured, container }) =>
    Effect.sync(() => {
      editor?.commands.clearSearch()
      structured?.clear()
      // Restore focus to the artifact pane so panel hotkeys fire immediately
      container?.focus()
      return Component.noop
    }),
)

// A small cache for the raw scan: `parts` runs on every render, the hook's `useMemo` ran once per (content, query, kind).
let lastRawScan: {
  content: string
  query: string
  kind: ArtifactRendererKind
  matches: ArtifactSearchCurrentMatch[]
} | null = null

const rawMatchesOf = (content: string, query: string, kind: ArtifactRendererKind) => {
  if (
    lastRawScan !== null &&
    lastRawScan.content === content &&
    lastRawScan.query === query &&
    lastRawScan.kind === kind
  ) {
    return lastRawScan.matches
  }
  const matches = findRawMatches(content, query, kind)
  lastRawScan = { content, query, kind, matches }
  return matches
}

// A cheap fingerprint of the content, so the sync Subscription can be keyed on it (deps are primitives).
const fingerprint = (content: string) => {
  let hash = 2166136261
  for (let i = 0; i < content.length; i++) {
    hash = Math.imul(hash ^ content.charCodeAt(i), 16777619)
  }
  return `${content.length}:${hash >>> 0}`
}

type SearchProps = typeof ArtifactSearchProps.Type
type SearchModel = typeof ArtifactSearchModel.Type

const effectiveIndex = (model: SearchModel, props: SearchProps) =>
  model.indexTab === props.activeTab ? model.currentIndex : 0

const totalMatchesOf = (model: SearchModel, props: SearchProps) => {
  if (!model.query) {
    return 0
  }
  const kind = rendererKindOf(props)
  if (kind === 'raw') {
    return rawMatchesOf(props.content, model.query, kind).length
  }
  return model.editorMatches
}

// The port of `useArtifactSearch`. A headless owner: the caller holds `open`, this holds the query, the match cursor and
// the editor sync.
//   ArtifactSearch(h, {
//     props: { open, content, activeTab, rendererKind, editor, structuredSearch, contentContainer },
//     onEmit: { Navigated: () => ..., RequestedClose: () => ... },
//     view: (artifactSearch) => ...,
//   })
// The closure reads `artifactSearch.query`, `.currentIndex`, `.totalMatches`, `.searchCurrentMatch` and draws the bar with
// the parts `queryInput(h.input)`, `previous(h.button)`, `next(h.button)`, `close(h.button)`.
// Differences from the hook: the refs become props holding their current values (re-pass `editor` once it exists);
// `openSearch` / `toggleSearch` are the caller setting `open`, and on `open` going false the owner clears the query, the
// editor search and restores focus to `contentContainer`; the input is focused and selected when `open` turns true.
export const ArtifactSearch = Html.component({
  name: 'UiArtifactSearch',
  props: ArtifactSearchProps,
  model: ArtifactSearchModel,
  message: ArtifactSearchMessage,
  events: ArtifactSearchEvents,
}).make({
  init: ($) => ({
    wasOpen: false,
    query: '',
    currentIndex: 0,
    indexTab: $.props.activeTab,
    editorMatches: 0,
  }),
  update: {
    UpdatedQuery: ($, { value }) =>
      $.evolve({ query: value, currentIndex: 0, indexTab: $.props.activeTab, editorMatches: 0 }).run(
        ApplySearchQuery.make({ ...toArgs(targetsOf($.props)), query: value }),
      ),
    CompletedApplyQuery: ($, { editorMatches, navigated }) => {
      const stepped = $.evolve({ editorMatches })
      return navigated ? stepped.emit(ArtifactSearchEvents.Navigated()) : stepped
    },
    ChangedSource: ($) =>
      $.evolve({ currentIndex: 0, indexTab: $.props.activeTab }).run(
        SyncSearch.make({ ...toArgs(targetsOf($.props)), query: $.model.query }),
      ),
    CompletedSyncSearch: ($, { editorMatches }) => $.evolve({ editorMatches }),
    ChangedOpen: ($, { open }) => {
      if (open && !$.model.wasOpen) {
        return $.evolve({ wasOpen: true })
          .run(HtmlCommand.focus(SearchInput, silent))
          .run(HtmlCommand.select(SearchInput, silent))
      }
      if (!open && $.model.wasOpen) {
        return $.evolve({ wasOpen: false, query: '', currentIndex: 0, indexTab: $.props.activeTab, editorMatches: 0 }).run(
          CloseSearch.make({
            editor: $.props.editor,
            structured: $.props.structuredSearch ?? null,
            container: $.props.contentContainer ?? null,
          }),
        )
      }
      return $.model
    },
    // Wrap the cursor, drive the editor, then (once driven) tell the caller; keep the input focused so panel-level
    // hotkeys (e.g. vim `gg`) don't fire after navigation.
    ClickedNextMatch: ($) => {
      const total = totalMatchesOf($.model, $.props)
      if (total === 0) {
        return $.model
      }
      const index = (effectiveIndex($.model, $.props) + 1) % total
      return $.evolve({ currentIndex: index, indexTab: $.props.activeTab })
        .run(DriveSearchIndex.make({ ...toArgs(targetsOf($.props)), index }))
        .run(HtmlCommand.focus(SearchInput, silent))
    },
    ClickedPreviousMatch: ($) => {
      const total = totalMatchesOf($.model, $.props)
      if (total === 0) {
        return $.model
      }
      const index = (effectiveIndex($.model, $.props) - 1 + total) % total
      return $.evolve({ currentIndex: index, indexTab: $.props.activeTab })
        .run(DriveSearchIndex.make({ ...toArgs(targetsOf($.props)), index }))
        .run(HtmlCommand.focus(SearchInput, silent))
    },
    ClickedClose: ($) => $.emit(ArtifactSearchEvents.RequestedClose()),
    CompletedDriveIndex: ($) => $.emit(ArtifactSearchEvents.Navigated()),
  },
  subscriptions: ({ props }) => [
    Subscription.make('ArtifactSearch.open', [props.open], ([open]) =>
      Stream.make(ArtifactSearchMessage.ChangedOpen({ open })),
    ),
    Subscription.make('ArtifactSearch.step', [props.step?.id ?? 0, props.step?.direction ?? 'next'], ([id, direction]) =>
      id === 0
        ? Stream.never
        : Stream.make(
            direction === 'next' ? ArtifactSearchMessage.ClickedNextMatch() : ArtifactSearchMessage.ClickedPreviousMatch(),
          ),
    ),
    Subscription.make(
      'ArtifactSearch.source',
      [props.activeTab, rendererKindOf(props), fingerprint(props.content)],
      () => Stream.make(ArtifactSearchMessage.ChangedSource()),
    ),
  ],
  parts: (p, model) => {
    const kind = rendererKindOf(p.props)
    const rawMatches = rawMatchesOf(p.props.content, model.query, kind)
    const index = effectiveIndex(model, p.props)
    return {
      isOpen: p.props.open,
      query: model.query,
      currentIndex: index,
      totalMatches: totalMatchesOf(model, p.props),
      searchCurrentMatch: kind === 'raw' ? (rawMatches[index] ?? null) : null,
      queryInput: p.part('input', (b) =>
        b
          .ref(SearchInput)
          .value(model.query)
          .on('input', ({ value }) => ArtifactSearchMessage.UpdatedQuery({ value })),
      ),
      previous: p.part('button', (b) => b.on('click', ArtifactSearchMessage.ClickedPreviousMatch())),
      next: p.part('button', (b) => b.on('click', ArtifactSearchMessage.ClickedNextMatch())),
      close: p.part('button', (b) => b.on('click', ArtifactSearchMessage.ClickedClose())),
    }
  },
})
