import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html, HtmlCommand } from '@effect/ui/html'
import type { Editor } from '@tiptap/react'
import { Effect, Equal, Queue, Schema, Stream } from 'effect'
import { toast } from 'sonner'
import { uuidv7 } from 'uuidv7'

import { opaque } from '../../effect-ui/opaque'
import {
  blockOffsetToPos,
  collectAnchorBlocks,
  createRangeAnchor,
  createWholeBlockAnchor,
} from '../anchor/block-text-offsets'
import type { AnchorV2 } from '../anchor/types'
import { revealDeepLinkTarget } from '../comments/comment-deep-link'
import { pickThreadCoveringTarget, verdictAlreadyPresent } from '../comments/document-review'
import { projectArtifactComments, type ProjectedCommentThread } from '../comments/project-comments'
import type { BlockCommentSubmission } from '../compose/BlockCommentComposer.ui'
import { APPROXIMATE_MARKER_ROOT_IDS_ATTRIBUTE } from '../overlay/CommentApproximateMarkerOverlayV2.ui'
import { setSectionFolding } from '../folding/SectionFoldingExtension'
import { buildSectionRanges, getFoldedHeadingIdsContainingPosition, getVisibleBlocks } from '../folding/section-ranges'
import { APPROVE_ACTION, DELETE_ACTION } from '../toolbar/review-actions'
import {
  buildHeadingAnchors,
  buildOutline,
  collectDocumentHeadings,
  flattenOutline,
  type OutlineItem,
} from '../toc/build-outline'
import { addOpenCommentCounts } from '../toc/comment-counts'
import { buildNavigableBlocks, type NavigableBlock } from '../viewer/build-navigable-blocks'
import { scrollBlockIntoViewWithComfort } from '../viewer/comfort-scroll'
import {
  setActiveCommentHighlights,
  setCommentHighlightProjection,
  setPendingHighlight,
} from '../viewer/CommentHighlightExtension'
import { setKeyboardBlockFocus } from '../viewer/KeyboardFocusExtension'
import { startKeyboardRange, stepKeyboardRange, type KeyboardRangeState } from '../viewer/keyboard-range'
import {
  idleReviewTarget,
  transitionReviewTarget,
  type ReviewTarget,
  type ReviewTargetEvent,
  type ReviewTargetOutcome,
} from '../viewer/review-target'
import {
  computeRestoredScrollPosition,
  createScrollRestorationTarget,
  resolveScrollRestorationBlock,
  selectReadingBlock,
  type ReadingBlockGeometry,
} from '../viewer/scroll-restoration'
import { pickSeedBlockId, type SeedBlockGeometry } from '../viewer/seed-block'
import type { SelectionIntent, SelectionResult } from '../viewer/selection'
import {
  createMarkdownViewerV2Editor,
  replaceEditorMarkdown,
  type MarkdownViewerV2EditorOptions,
  type SelectionInputSource,
} from '../viewer/useMarkdownViewerV2Editor.ui'
import type { ArtifactSearchStorage } from '../../markdown-viewer/ArtifactSearchExtension'
import type {
  ArtifactControllerPorts,
  ArtifactPresentationHandle,
  ArtifactReadingSurface,
  ArtifactScrollSnapshotInput,
} from './types'
import { ACTIVATION_LINE_PX, setActiveHeadingId, trackOutlineScroll, useActiveOutlineStore } from './useActiveOutlineSection.ui'
import {
  initialPanelVisibility,
  isCommentRailOpen,
  isOutlineOpen,
  nextOutlinePreference,
  ObserveViewerContainer,
  reducePanelVisibility,
  withPanelPresentation,
  type PanelVisibilityState,
  type ViewerContainerMeasure,
} from './useArtifactPanelVisibility.ui'
import { useArtifactCommentFocusStore } from './transient-focus-store'

/** Same re-arm threshold as the tables' focus-follows-mouse handler. */
export const MOUSE_MOVE_THRESHOLD_PX = 5

export const SCROLL_KEYS = new Set(['ArrowDown', 'ArrowUp', 'End', 'Home', 'PageDown', 'PageUp', ' '])

export interface PointerPosition {
  x: number
  y: number
}

export function isEditableTarget(target: HTMLElement): boolean {
  return (
    target.isContentEditable ||
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT'
  )
}

export function isCopyShortcut(event: KeyboardEvent): boolean {
  return event.metaKey || event.ctrlKey
}

/**
 * Measure each block's top edge relative to the scroll container's client top,
 * in document order, skipping blocks without a rendered HTML element.
 */
export function buildSeedGeometries(
  view: NonNullable<Editor['view']>,
  blocks: NavigableBlock[],
  scrollEl: HTMLElement | null,
): SeedBlockGeometry[] {
  if (!scrollEl) return []
  const containerTop = scrollEl.getBoundingClientRect().top
  const geometries: SeedBlockGeometry[] = []
  for (const block of blocks) {
    const dom = view.nodeDOM(block.pos)
    if (!(dom instanceof HTMLElement)) continue
    geometries.push({ id: block.id, top: dom.getBoundingClientRect().top - containerTop })
  }
  return geometries
}

/**
 * Resolve the navigable block the pointer is currently over, or null when the
 * pointer is outside the document container or not over a block.
 */
export function resolveHoveredBlockId(
  view: NonNullable<Editor['view']>,
  blocks: NavigableBlock[],
  scrollEl: HTMLElement | null,
  pointer: PointerPosition | null,
): string | null {
  if (!scrollEl || !pointer) return null
  const rect = scrollEl.getBoundingClientRect()
  if (pointer.x < rect.left || pointer.x > rect.right || pointer.y < rect.top || pointer.y > rect.bottom) {
    return null
  }
  const posInfo = view.posAtCoords({ left: pointer.x, top: pointer.y })
  if (!posInfo) return null
  const block = blocks.find((candidate) => posInfo.pos >= candidate.pos && posInfo.pos < candidate.end)
  return block?.id ?? null
}

/**
 * On the first `j/k` press with no focused block, choose the seed block: the
 * block under the pointer if hovering the document, otherwise the block nearest
 * the activation line. Returns the index into `blocks`, or 0 when nothing can be
 * measured.
 */
export function deriveStartingIndex(
  view: NonNullable<Editor['view']>,
  blocks: NavigableBlock[],
  scrollEl: HTMLElement | null,
  pointer: PointerPosition | null,
): number {
  const geometries = buildSeedGeometries(view, blocks, scrollEl)
  const hoveredBlockId = resolveHoveredBlockId(view, blocks, scrollEl, pointer)
  const seedId = pickSeedBlockId(geometries, ACTIVATION_LINE_PX, hoveredBlockId)
  if (seedId == null) return 0
  const index = blocks.findIndex((block) => block.id === seedId)
  return index >= 0 ? index : 0
}

/** Leading caret rect for a PM range (the range start), for toolbar positioning. */
export function rangeRect(view: NonNullable<Editor['view']>, from: number): DOMRect | null {
  try {
    const start = view.coordsAtPos(from)
    return new DOMRect(start.left, start.top, 0, start.bottom - start.top)
  } catch {
    return null
  }
}

/**
 * Build the exact `SelectionIntent` for a keyboard range that spans complete
 * blocks. Returns null when the endpoints are not commentable text.
 */
export function buildKeyboardRangeIntent(
  view: NonNullable<Editor['view']>,
  selectedIds: string[],
): SelectionIntent | null {
  if (selectedIds.length === 0) return null
  const doc = view.state.doc
  const anchorBlocks = collectAnchorBlocks(doc)
  const firstBlock = anchorBlocks.find((block) => block.id === selectedIds[0])
  const lastBlock = anchorBlocks.find((block) => block.id === selectedIds[selectedIds.length - 1])
  if (!firstBlock || !lastBlock) return null
  const from = blockOffsetToPos(firstBlock, 0)
  const to = blockOffsetToPos(lastBlock, lastBlock.text.length)
  const anchor = createRangeAnchor(doc, from, to)
  if (!anchor) return null
  return { from, to, anchor, quote: anchor.selectedText, rect: rangeRect(view, from) }
}

/**
 * The nearest element for a position. Unlike `nodeDOM` this also resolves inline
 * positions inside a text block, so a precise range comment can be scrolled in.
 */
export function elementAtPos(view: NonNullable<Editor['view']>, pos: number): HTMLElement | null {
  try {
    const { node } = view.domAtPos(pos)
    const el = node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : node.parentElement
    return el instanceof HTMLElement ? el : null
  } catch {
    return null
  }
}

/**
 * Where an Outdated root with an approximate hint lives in the document: its
 * mounted marker, else the surviving neighbor block. `marker` is false for the
 * fallback so callers never emphasize replacement content as the anchor.
 */
export function approximateTarget(
  view: NonNullable<Editor['view']>,
  thread: ProjectedCommentThread,
): { element: HTMLElement; marker: boolean } | null {
  const hint = thread.approximate
  if (!hint) return null
  const layer = view.dom.closest('.artifact-viewer-v2-comment-layer')
  const marker = layer?.querySelector(
    `[${APPROXIMATE_MARKER_ROOT_IDS_ATTRIBUTE}~="${CSS.escape(thread.root.id)}"]`,
  )
  if (marker instanceof HTMLElement) return { element: marker, marker: true }
  try {
    const block = view.nodeDOM(hint.blockPos)
    return block instanceof HTMLElement ? { element: block, marker: false } : null
  } catch {
    return null
  }
}

/** Remeasure the retained PM range without changing browser selection or its anchor. */
export function rangeRectFromEditor(editor: Editor | null, from: number, to: number): DOMRect | null {
  if (!editor?.view || editor.isDestroyed) return null
  try {
    const start = editor.view.domAtPos(from)
    const end = editor.view.domAtPos(to)
    const range = document.createRange()
    range.setStart(start.node, start.offset)
    range.setEnd(end.node, end.offset)
    const rect = range.getBoundingClientRect()
    if (rect.width > 0 || rect.height > 0) return rect
  } catch {
    // Atom node views may not expose text endpoints; use their leading caret.
  }
  try {
    const start = editor.view.coordsAtPos(from)
    return new DOMRect(start.left, start.top, 0, start.bottom - start.top)
  } catch {
    return null
  }
}

// The port of `useArtifactController`, the Artifact Viewer V2 deep behaviour hook, as a headless owner `ArtifactController`
// (name 'UiArtifactController'). The hook's `useState`s are its Model, its `useEffect`s and listeners are Subscriptions and
// Mounts, the imperative editor / store / port work runs in Commands, and the view-model it returned is what `parts` returns.
//
//   ArtifactController(h, {
//     props: { ports, hotkeys },
//     onEmit: { ResolvedHeadingLinkNavigation: ({ headingId, found }) => ... },
//     view: (artifactController) => ...,
//   })
//
// - `ports` is the hook's `ports`, except `ports.document` is a `MarkdownViewerV2EditorOptions` (its renderers are view functions).
// - `hotkeys` is the app's `hotkeyStream` (apps/riptide-ui `effect-ui/hotkeys.ui.ts`): packages/ui cannot import the app's scope
//   manager. Pass it as is; every registration of the hook becomes a Subscription over it.
// - The closure receives the view-model: data fields (`editor`, `outlineItems`, `blocks`, `threads`, `composer`, ...), `search`,
//   the two persistence functions `submitComment` / `submitReply` (they only persist and toast: the composers already emit a
//   dismiss request after they persisted, which replaces the hook's `dismissComposer()` / `closeReplyComposer()` on success),
//   and the DOM parts the hook's callback refs became:
//     `viewerContainer(div)`  (was `viewerContainerRef`), `documentScroll(el)` (was `documentScrollRef`),
//     `rail(el)`              (was `railRef`),            `sync(el)`  (was BOTH `syncHighlights` and `syncScrollRestoration`:
//                                                           put it once, on a hidden element, as the hook asked),
//     `searchInput(input)`, `searchPrevious(button)`, `searchNext(button)`, `searchClose(button)`,
//     `trigger(button, request)` binds a click to any request message below.
// - Callbacks of the view-model (`onToggleOutline`, `activateThread`, `onResolveThread`, ...) are request messages, built with
//   `ArtifactControllerMessage.X(...)` and listed in `ArtifactControllerRequest`. A descendant sends one with
//   `$.send(ArtifactController, message)`. A consumer that only holds the owner (it cannot send to its own child) renders
//   `ArtifactControllerSend(h, { key, props: { request }, onEmit: { Sent: () => ...clear the pending request } })` inside the
//   closure: it sends once when it mounts.
// - `presentationHandle`'s three methods are the requests `PreparedPresentationChange`, `CompletedPresentationChange` and
//   `CancelledPendingRestoration`; `onHeadingLinkNavigate`'s boolean is the event `ResolvedHeadingLinkNavigation`.

export interface ArtifactControllerPortsUi extends Omit<ArtifactControllerPorts, 'document'> {
  readonly document: MarkdownViewerV2EditorOptions
}

export interface ArtifactHotkeyOptions {
  readonly scopes: readonly string[]
  readonly preventDefault: boolean
  readonly enableOnFormTags: boolean
  readonly ignoreEventWhen?: ((event: KeyboardEvent) => boolean) | undefined
}

export interface ArtifactHotkeyPress {
  readonly shift: boolean
}

// Same shape as the app's `hotkeyStream(keys, options)`.
export type ArtifactHotkeyStream = (
  keys: string | readonly string[],
  options: ArtifactHotkeyOptions,
) => Stream.Stream<ArtifactHotkeyPress>

type ProseDoc = Editor['state']['doc']
type ReviewTargetState = ReviewTargetOutcome['state']
type SectionRanges = ReturnType<typeof buildSectionRanges>
type AnchorBlocks = ReturnType<typeof collectAnchorBlocks>
type Projection = ReturnType<typeof projectArtifactComments>

const NO_THREADS: ProjectedCommentThread[] = []
const NO_BLOCKS: NavigableBlock[] = []
const NO_HIGHLIGHTS: Projection['highlights'] = []

const ControllerHotkeyName = Schema.Literals([
  'openSearch',
  'moveSearch',
  'toggleOutline',
  'toggleCommentRail',
  'foldSection',
  'unfoldSection',
  'nextBlock',
  'previousBlock',
  'pageDown',
  'pageUp',
  'firstBlock',
  'lastBlock',
  'toggleFocusHotkeys',
  'extendRangeDown',
  'extendRangeUp',
  'compose',
  'deleteBlock',
  'approveBlock',
  'undoVerdict',
  'resolveThread',
])
type ControllerHotkeyName = typeof ControllerHotkeyName.Type

const PresentationSchema = Schema.UndefinedOr(Schema.Literals(['sidebar', 'fullscreen']))

export const ArtifactControllerMessage = UiSchema.TaggedEnum({
  // Requests: the hook's view-model callbacks.
  ToggledOutline: {},
  ClickedOutlineItem: { item: opaque<OutlineItem>() },
  ToggledFold: { headingId: Schema.String },
  RequestedHeadingLinkNavigation: { headingId: Schema.String },
  ToggledFocusHotkeys: {},
  ToggledCommentRail: {},
  RequestedOpenCommentRail: {},
  RequestedCompose: { block: opaque<NavigableBlock>() },
  ClickedCommentSelection: {},
  RequestedDismissSelection: {},
  RequestedCloseComposer: {},
  RequestedDismissComposer: {},
  RequestedVerdict: { kind: Schema.Literals(['deletion', 'approval']) },
  RequestedUndoVerdict: {},
  RequestedActivateThread: { rootId: Schema.String, reveal: Schema.Literals(['rail', 'document']) },
  RequestedHoverThread: { rootId: Schema.NullOr(Schema.String) },
  RequestedRevealThread: { rootId: Schema.String },
  RequestedOpenReplyComposer: { rootId: Schema.String },
  RequestedCloseReplyComposer: {},
  RequestedResolveThread: { rootId: Schema.String },
  RequestedReopenThread: { rootId: Schema.String },
  RequestedOpenSearch: {},
  RequestedCloseSearch: {},
  UpdatedSearchQuery: { query: Schema.String },
  RequestedNextSearchMatch: {},
  RequestedPreviousSearchMatch: {},
  PreparedPresentationChange: {},
  CompletedPresentationChange: {},
  CancelledPendingRestoration: {},
  // Facts from the editor, the document, the listeners and the Commands.
  CreatedEditor: { editor: opaque<Editor>() },
  UpdatedDoc: { doc: opaque<ProseDoc>() },
  ChangedContent: { content: Schema.String },
  ChangedPresentation: { presentation: PresentationSchema },
  ReceivedSelection: {
    result: opaque<SelectionResult>(),
    editor: opaque<Editor>(),
    source: Schema.Literals(['mouse', 'keyboard']),
  },
  MeasuredViewerContainer: { measure: opaque<ViewerContainerMeasure>() },
  PressedHotkey: { name: ControllerHotkeyName, shift: Schema.Boolean },
  ClearedSelectedThread: {},
  FocusedBlockUnderPointer: { blockId: Schema.String },
  EscapedPendingRange: {},
  EscapedBlockFocus: {},
  BumpedLayoutRevision: {},
  BumpedPresentationRevision: {},
  RestoredBlockFocus: { blockId: Schema.String },
  PrunedFoldedHeadings: { ids: opaque<ReadonlySet<string>>() },
  CompletedSearchQuery: { index: Schema.Number, total: Schema.Number },
  CompletedMoveSearch: { index: Schema.Number, matchFrom: Schema.NullOr(Schema.Number) },
  CompletedScrollPage: { blockId: Schema.NullOr(Schema.String) },
  SucceededPersistReply: {},
})
export type ArtifactControllerMessage = typeof ArtifactControllerMessage.Type

export const ArtifactControllerEvents = UiSchema.TaggedEnum({
  // The hook's `onHeadingLinkNavigate` returned whether the heading was found and revealed.
  ResolvedHeadingLinkNavigation: { headingId: Schema.String, found: Schema.Boolean },
})

const REQUEST_TAGS = [
  'ToggledOutline',
  'ClickedOutlineItem',
  'ToggledFold',
  'RequestedHeadingLinkNavigation',
  'ToggledFocusHotkeys',
  'ToggledCommentRail',
  'RequestedOpenCommentRail',
  'RequestedCompose',
  'ClickedCommentSelection',
  'RequestedDismissSelection',
  'RequestedCloseComposer',
  'RequestedDismissComposer',
  'RequestedVerdict',
  'RequestedUndoVerdict',
  'RequestedActivateThread',
  'RequestedHoverThread',
  'RequestedRevealThread',
  'RequestedOpenReplyComposer',
  'RequestedCloseReplyComposer',
  'RequestedResolveThread',
  'RequestedReopenThread',
  'RequestedOpenSearch',
  'RequestedCloseSearch',
  'UpdatedSearchQuery',
  'RequestedNextSearchMatch',
  'RequestedPreviousSearchMatch',
  'PreparedPresentationChange',
  'CompletedPresentationChange',
  'CancelledPendingRestoration',
] as const satisfies ReadonlyArray<ArtifactControllerMessage['_tag']>

export type ArtifactControllerRequest = Extract<ArtifactControllerMessage, { _tag: (typeof REQUEST_TAGS)[number] }>

// ---------------------------------------------------------------------------------------------------------------------
// Per-instance runtime: what the hook kept in `useRef`s and in the closure of its DOM listeners. None of it renders.
// ---------------------------------------------------------------------------------------------------------------------

interface ElementHolder {
  current: HTMLElement | null
}

// What the document listeners read: the hook's `latestRef`.
interface ListenerLatest {
  readonly editor: Editor | null
  readonly visibleBlocks: NavigableBlock[]
  readonly navigationEnabled: boolean
  readonly hasPendingRange: boolean
  readonly hostEscapeReady: boolean
  readonly effectiveSelectedRootId: string | null
  readonly focusedBlockId: string | null
  readonly setLastNavWasHotkey: (value: boolean) => void
}

// What the reading restoration reads: the hook's `restorationLatestRef`.
interface RestorationLatest {
  readonly editor: Editor | null
  readonly visibleBlocks: NavigableBlock[]
  readonly anchorBlocks: AnchorBlocks
  readonly focusedBlockId: string | null
  readonly artifactId: string
  readonly ports: ArtifactControllerPortsUi
}

type RestorationEvent =
  | { readonly type: 'layout' }
  | { readonly type: 'presentation' }
  | { readonly type: 'focus'; readonly blockId: string }

type SelectionHandler = (result: SelectionResult, editor: Editor, source: SelectionInputSource) => void

const memo1 = <Args extends ReadonlyArray<unknown>, Out>(compute: (...args: Args) => Out) => {
  let last: { readonly args: Args; readonly value: Out } | undefined
  return (...args: Args): Out => {
    if (last !== undefined && last.args.every((arg, index) => Object.is(arg, args[index]))) {
      return last.value
    }
    const value = compute(...args)
    last = { args, value }
    return value
  }
}

// The hook's `useMemo`s, one entry each, per instance.
const createMemos = () => ({
  // The hook's `presentationHandle`, for a consumer that hands it to its own host (`ArtifactPresentationHandle`).
  presentationHandle: memo1(
    (restoration: ReadingRestoration): ArtifactPresentationHandle => ({
      preparePresentationChange: () => restoration.prepare(),
      completePresentationChange: () => restoration.complete(),
      cancelPendingRestoration: () => restoration.cancelFromHandle(),
    }),
  ),
  outline: memo1((doc: ProseDoc | null) => (doc ? buildOutline(collectDocumentHeadings(doc)) : [])),
  headingIds: memo1((items: OutlineItem[]) => new Set(flattenOutline(items).map((item) => item.id))),
  folded: memo1(
    (requested: ReadonlySet<string>, ids: ReadonlySet<string>) =>
      new Set([...requested].filter((headingId) => ids.has(headingId))),
  ),
  headingAnchors: memo1((doc: ProseDoc | null) => (doc ? buildHeadingAnchors(collectDocumentHeadings(doc)) : [])),
  blocks: memo1((doc: ProseDoc | null, items: OutlineItem[]) => (doc ? buildNavigableBlocks(doc, items) : NO_BLOCKS)),
  projection: memo1(
    (
      rows: ArtifactControllerPortsUi['comments']['rows'],
      doc: ProseDoc | null,
      authors: ArtifactControllerPortsUi['comments']['authors'],
    ) => (doc ? projectArtifactComments(rows, doc, authors) : null),
  ),
  outlineItems: memo1((items: OutlineItem[], blocks: NavigableBlock[], projection: Projection | null) =>
    addOpenCommentCounts(items, blocks, projection),
  ),
  sectionRanges: memo1((items: ReturnType<typeof addOpenCommentCounts>, blocks: NavigableBlock[]) =>
    buildSectionRanges(items, blocks),
  ),
  visibleBlocks: memo1((blocks: NavigableBlock[], ranges: SectionRanges, folded: ReadonlySet<string>) =>
    getVisibleBlocks(blocks, ranges, folded),
  ),
  anchorBlocks: memo1((doc: ProseDoc | null) => (doc ? collectAnchorBlocks(doc) : [])),
  composeBlockAnchor: memo1((block: NavigableBlock | null, doc: ProseDoc | null, anchors: AnchorBlocks) => {
    if (!block || !doc) {
      return null
    }
    const index = anchors.findIndex((candidate) => candidate.pos === block.pos)
    return index === -1 ? null : createWholeBlockAnchor(anchors, index)
  }),
  selectionToolbar: memo1(
    (reviewTarget: ReviewTargetState, editor: Editor | null, _layoutRevision: number): { rect: DOMRect } | null => {
      if (reviewTarget.phase !== 'pending' || reviewTarget.target.kind !== 'range') {
        return null
      }
      const intent = reviewTarget.target.intent
      const rect = rangeRectFromEditor(editor, intent.from, intent.to) ?? intent.rect
      return rect ? { rect } : null
    },
  ),
  composer: memo1(
    (
      composeRange: SelectionIntent | null,
      composeBlock: NavigableBlock | null,
      composeBlockAnchor: AnchorV2 | null,
      editor: Editor | null,
      _layoutRevision: number,
    ): { anchor: AnchorV2; rect: DOMRect } | null => {
      if (composeRange) {
        const rect = rangeRectFromEditor(editor, composeRange.from, composeRange.to) ?? composeRange.rect
        if (!rect) {
          return null
        }
        return { anchor: composeRange.anchor, rect }
      }
      if (!composeBlock || !composeBlockAnchor || !editor?.view) {
        return null
      }
      const dom = editor.view.nodeDOM(composeBlock.pos)
      if (!(dom instanceof HTMLElement)) {
        return null
      }
      return { anchor: composeBlockAnchor, rect: dom.getBoundingClientRect() }
    },
  ),
})

// The reading position capture and restoration: the hook's `restoration*Ref`s and callbacks, as one object.
class ReadingRestoration {
  private element: HTMLElement | null = null
  private cleanup: (() => void) | null = null
  private generation = 0
  private frames: number[] = []
  private captureFrame: number | null = null
  private applying = false
  private presentationPending = false
  private restoredRevision: number | null = null
  private allowInitialSameWriter = true
  private sink: ((event: RestorationEvent) => void) | null = null

  constructor(private readonly runtime: ControllerRuntime) {}

  connect(sink: ((event: RestorationEvent) => void) | null) {
    this.sink = sink
  }

  private emit(event: RestorationEvent) {
    this.sink?.(event)
  }

  cancelPending() {
    this.generation++
    for (const frame of this.frames) {
      cancelAnimationFrame(frame)
    }
    this.frames = []
    this.applying = false
  }

  capture(keyboardBlockId?: string, forceKeyboardFocused?: boolean) {
    const current = this.runtime.restorationLatest
    const port = current.ports.scrollRestoration
    const scrollElement = this.element
    const view = current.editor?.view
    if (!port?.ownsReadingFocus || this.applying || !scrollElement || !view) {
      return
    }

    const viewport = scrollElement.getBoundingClientRect()
    const geometries: ReadingBlockGeometry[] = []
    for (const block of current.visibleBlocks) {
      const node = view.nodeDOM(block.pos)
      if (!(node instanceof HTMLElement)) {
        continue
      }
      const rect = node.getBoundingClientRect()
      geometries.push({ block, top: rect.top, bottom: rect.bottom })
    }
    const keyboardFocused = forceKeyboardFocused ?? this.runtime.focusSource === 'keyboard'
    const selected = selectReadingBlock(
      geometries,
      viewport.top,
      keyboardBlockId ?? current.focusedBlockId,
      keyboardFocused,
    )
    const target = selected ? createScrollRestorationTarget(current.anchorBlocks, selected, viewport.top) : null
    const snapshot: ArtifactScrollSnapshotInput = {
      artifactId: current.artifactId,
      scrollTop: scrollElement.scrollTop,
      anchor: target?.anchor ?? null,
      anchorViewportOffset: target?.anchorViewportOffset ?? 0,
      keyboardFocused: keyboardFocused && target != null,
      writer: port.writer,
    }
    port.publishSnapshot(snapshot)
  }

  scheduleCapture() {
    if (this.captureFrame !== null || this.applying) {
      return
    }
    this.captureFrame = requestAnimationFrame(() => {
      this.captureFrame = null
      this.capture()
    })
  }

  cancelScheduledCapture() {
    if (this.captureFrame === null) {
      return
    }
    cancelAnimationFrame(this.captureFrame)
    this.captureFrame = null
  }

  private apply(generation: number, revision: number) {
    if (generation !== this.generation) {
      return
    }
    const current = this.runtime.restorationLatest
    const port = current.ports.scrollRestoration
    const snapshot = port?.snapshot
    const scrollElement = this.element
    const view = current.editor?.view
    if (
      !snapshot ||
      snapshot.revision !== revision ||
      snapshot.artifactId !== current.artifactId ||
      !port?.ownsReadingFocus ||
      current.editor?.isDestroyed ||
      !scrollElement ||
      !view
    ) {
      return
    }

    const resolvedBlock = resolveScrollRestorationBlock(current.anchorBlocks, snapshot.anchor)
    const resolvedNode = resolvedBlock ? view.nodeDOM(resolvedBlock.pos) : null
    const viewportTop = scrollElement.getBoundingClientRect().top
    const currentOffset =
      resolvedNode instanceof HTMLElement ? resolvedNode.getBoundingClientRect().top - viewportTop : null
    const restored = computeRestoredScrollPosition({
      anchorBlocks: current.anchorBlocks,
      anchor: snapshot.anchor,
      currentScrollTop: scrollElement.scrollTop,
      currentAnchorViewportOffset: currentOffset,
      savedAnchorViewportOffset: snapshot.anchorViewportOffset,
      fallbackScrollTop: snapshot.scrollTop,
    })
    this.applying = true
    scrollElement.scrollTop = restored.scrollTop

    if (snapshot.keyboardFocused && restored.resolvedBlock) {
      const block = current.visibleBlocks.find((candidate) => candidate.pos === restored.resolvedBlock?.pos)
      if (block) {
        this.runtime.focusSource = 'keyboard'
        this.emit({ type: 'focus', blockId: block.id })
        setKeyboardBlockFocus(view, block.pos)
        current.ports.focus.setLastNavWasHotkey(true)
      }
    }
  }

  schedule(force = false) {
    const current = this.runtime.restorationLatest
    const port = current.ports.scrollRestoration
    const snapshot = port?.snapshot
    if (
      !snapshot ||
      snapshot.artifactId !== current.artifactId ||
      !port?.ownsReadingFocus ||
      !this.element ||
      !current.editor?.view ||
      current.editor.isDestroyed ||
      (!force && this.restoredRevision != null && snapshot.revision <= this.restoredRevision)
    ) {
      if (force) {
        this.presentationPending = false
        this.cancelPending()
      }
      return
    }
    // A fresh keyed mount restores its saved snapshot, including one written by the same surface. Once mounted, a surface
    // only consumes a revision from the other surface when it gains reading ownership.
    if (!force && !this.allowInitialSameWriter && snapshot.writer === port.writer) {
      this.restoredRevision = snapshot.revision
      return
    }
    this.cancelPending()
    const generation = this.generation
    this.applying = true
    const first = requestAnimationFrame(() => {
      this.frames = this.frames.filter((frame) => frame !== first)
      this.apply(generation, snapshot.revision)
      if (generation !== this.generation) {
        return
      }
      const second = requestAnimationFrame(() => {
        this.frames = this.frames.filter((frame) => frame !== second)
        this.apply(generation, snapshot.revision)
        if (generation !== this.generation) {
          return
        }
        this.restoredRevision = Math.max(this.restoredRevision ?? 0, snapshot.revision)
        this.allowInitialSameWriter = false
        this.applying = false
        if (force) {
          this.presentationPending = false
          this.emit({ type: 'layout' })
        }
      })
      this.frames.push(second)
    })
    this.frames.push(first)
  }

  // The hook's `syncScrollRestoration`, run on every commit.
  syncCommit() {
    if (this.element && !this.applying) {
      this.schedule()
    }
  }

  prepare() {
    const current = this.runtime.restorationLatest
    if (
      !this.element ||
      !current.editor?.view ||
      current.editor.isDestroyed ||
      !current.ports.scrollRestoration?.ownsReadingFocus
    ) {
      return
    }
    this.cancelScheduledCapture()
    // A reversal during application retains the last real reading anchor, not geometry from a half-applied presentation.
    const applying = this.applying
    this.cancelPending()
    if (!applying) {
      this.capture()
    }
    this.presentationPending = true
    this.applying = true
    this.emit({ type: 'presentation' })
  }

  // The Model's layout revision is bumped by the request's own `update`.
  complete() {
    if (!this.presentationPending) {
      return
    }
    this.schedule(true)
  }

  noteConsumedSnapshot() {
    this.presentationPending = false
    const snapshot = this.runtime.restorationLatest.ports.scrollRestoration?.snapshot
    if (snapshot?.artifactId === this.runtime.restorationLatest.artifactId) {
      this.restoredRevision = Math.max(this.restoredRevision ?? 0, snapshot.revision)
    }
    this.allowInitialSameWriter = false
  }

  cancelFromHandle() {
    this.noteConsumedSnapshot()
    this.cancelPending()
  }

  // The hook's `documentScrollRef(node)`: it ran again whenever the document changed.
  attach(node: HTMLElement | null) {
    if (this.element && !this.applying) {
      this.cancelScheduledCapture()
      this.capture()
    }
    this.cleanup?.()
    this.cleanup = null
    this.cancelPending()
    this.presentationPending = false
    this.element = node
    if (!node) {
      return
    }

    const cancelForInput = () => this.cancelFromHandle()
    const onKeyDown = (event: KeyboardEvent) => {
      if (SCROLL_KEYS.has(event.key)) {
        cancelForInput()
      }
    }
    const onScroll = () => this.scheduleCapture()
    node.addEventListener('scroll', onScroll, { passive: true })
    node.addEventListener('wheel', cancelForInput, { passive: true })
    node.addEventListener('touchstart', cancelForInput, { passive: true })
    node.addEventListener('pointerdown', cancelForInput, { passive: true })
    document.addEventListener('keydown', onKeyDown, true)
    let observer: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => this.capture())
      observer.observe(node)
    }
    this.cleanup = () => {
      node.removeEventListener('scroll', onScroll)
      node.removeEventListener('wheel', cancelForInput)
      node.removeEventListener('touchstart', cancelForInput)
      node.removeEventListener('pointerdown', cancelForInput)
      document.removeEventListener('keydown', onKeyDown, true)
      observer?.disconnect()
    }
    if (this.runtime.restorationLatest.ports.scrollRestoration?.snapshot) {
      this.schedule()
    } else {
      this.capture()
      this.allowInitialSameWriter = false
    }
  }

  // The hook's unmount cleanup, after `documentScrollRef(null)`.
  detach() {
    this.attach(null)
    this.cleanup?.()
    this.cleanup = null
    this.cancelScheduledCapture()
    this.cancelPending()
    this.sink = null
  }
}

interface ControllerRuntime {
  pointer: PointerPosition | null
  focusSource: 'mouse' | 'keyboard'
  keyboardPointer: PointerPosition | null
  scrollEl: HTMLElement | null
  readonly rail: ElementHolder
  readonly searchInput: ElementHolder
  suppressScrollTracking: (() => void) | null
  listenerLatest: ListenerLatest
  restorationLatest: RestorationLatest
  onSelection: SelectionHandler | null
  readonly memos: ReturnType<typeof createMemos>
  readonly restoration: ReadingRestoration
}

const createRuntime = (ports: ArtifactControllerPortsUi): ControllerRuntime => {
  const runtime: ControllerRuntime = {
    pointer: null,
    focusSource: 'mouse',
    keyboardPointer: null,
    scrollEl: null,
    rail: { current: null },
    searchInput: { current: null },
    suppressScrollTracking: null,
    listenerLatest: {
      editor: null,
      visibleBlocks: NO_BLOCKS,
      navigationEnabled: ports.keyboard.navigationEnabled,
      hasPendingRange: false,
      hostEscapeReady: false,
      effectiveSelectedRootId: null,
      focusedBlockId: null,
      setLastNavWasHotkey: ports.focus.setLastNavWasHotkey,
    },
    restorationLatest: {
      editor: null,
      visibleBlocks: NO_BLOCKS,
      anchorBlocks: [],
      focusedBlockId: null,
      artifactId: ports.identity.artifactId,
      ports,
    },
    onSelection: null,
    memos: createMemos(),
    // SAFETY: replaced on the next line, before anything reads it.
    restoration: undefined as unknown as ReadingRestoration,
  }
  return Object.assign(runtime, { restoration: new ReadingRestoration(runtime) })
}

// ---------------------------------------------------------------------------------------------------------------------
// Model
// ---------------------------------------------------------------------------------------------------------------------

const ControllerProps = Schema.Struct({
  ports: opaque<ArtifactControllerPortsUi>(),
  hotkeys: opaque<ArtifactHotkeyStream>(),
})
type ControllerProps = typeof ControllerProps.Type

const ControllerModel = Schema.Struct({
  panel: opaque<PanelVisibilityState>(),
  layoutRevision: Schema.Number,
  presentationChangeRevision: Schema.Number,
  focusHotkeysCollapsed: Schema.Boolean,
  focusedBlockId: Schema.NullOr(Schema.String),
  localFoldedHeadingIds: opaque<ReadonlySet<string>>(),
  searchOpen: Schema.Boolean,
  searchQuery: Schema.String,
  searchIndex: Schema.Number,
  searchTotal: Schema.Number,
  reviewTarget: opaque<ReviewTargetState>(),
  selectedRootId: Schema.NullOr(Schema.String),
  replyComposerRootId: Schema.NullOr(Schema.String),
  editor: opaque<Editor | null>(),
  doc: opaque<ProseDoc | null>(),
  appliedContent: Schema.String,
  runtime: opaque<ControllerRuntime>(),
})
type ControllerModel = typeof ControllerModel.Type

// ---------------------------------------------------------------------------------------------------------------------
// Derived values: what the hook computed during render, from the Model and the ports.
// ---------------------------------------------------------------------------------------------------------------------

const derive = (model: ControllerModel, props: ControllerProps) => {
  const { ports } = props
  const { comments, identity } = ports
  const memos = model.runtime.memos
  const { doc, editor, reviewTarget } = model

  const baseOutlineItems = memos.outline(doc)
  const currentHeadingIds = memos.headingIds(baseOutlineItems)
  const requestedFoldedHeadingIds = ports.folds?.foldedHeadingIds ?? model.localFoldedHeadingIds
  const foldedHeadingIds = memos.folded(requestedFoldedHeadingIds, currentHeadingIds)
  const headingAnchors = memos.headingAnchors(doc)
  const blocks = memos.blocks(doc, baseOutlineItems)
  const projection = memos.projection(comments.rows, doc, comments.authors)
  const threads = projection?.threads ?? NO_THREADS
  const resolvedThreads = projection?.resolvedThreads ?? NO_THREADS
  const highlights = projection?.highlights ?? NO_HIGHLIGHTS
  const outlineItems = memos.outlineItems(baseOutlineItems, blocks, projection)
  const sectionRanges = memos.sectionRanges(outlineItems, blocks)
  const visibleBlocks = memos.visibleBlocks(blocks, sectionRanges, foldedHeadingIds)
  const anchorBlocks = memos.anchorBlocks(doc)

  const composing = reviewTarget.phase === 'composing' ? reviewTarget.target : null
  const pending = reviewTarget.phase === 'pending' ? reviewTarget.target : null
  const composeBlock =
    composing?.kind === 'block' ? (visibleBlocks.find((block) => block.id === composing.blockId) ?? null) : null
  const composeRange = composing?.kind === 'range' ? composing.intent : null
  const pendingBlock =
    pending?.kind === 'block' ? (visibleBlocks.find((block) => block.id === pending.blockId) ?? null) : null
  const pendingRange = pending?.kind === 'range' ? pending.intent : null
  const hasPendingRange = pending?.kind === 'range'
  const keyboardRange = pending?.kind === 'range' && pending.owner === 'keyboard' ? pending.keyboard : null
  const hostEscapeReady = pending !== null && (pending.kind === 'block' || pending.owner === 'mouse')

  const selectionToolbar = memos.selectionToolbar(reviewTarget, editor, model.layoutRevision)
  const composeBlockAnchor = memos.composeBlockAnchor(composeBlock, doc, anchorBlocks)
  const composer = memos.composer(composeRange, composeBlock, composeBlockAnchor, editor, model.layoutRevision)

  const effectiveSelectedRootId =
    model.selectedRootId != null && threads.some((thread) => thread.root.id === model.selectedRootId)
      ? model.selectedRootId
      : null
  const effectiveReplyComposerRootId =
    model.replyComposerRootId != null && threads.some((thread) => thread.root.id === model.replyComposerRootId)
      ? model.replyComposerRootId
      : null
  const railInteractionActive =
    reviewTarget.phase === 'composing' ||
    (model.replyComposerRootId !== null &&
      comments.rows.some((row) => row.id === model.replyComposerRootId && !row.is_deleted && !row.is_resolved))
  const hasFocusedBlock = model.focusedBlockId !== null
  const targetActive = reviewTarget.phase !== 'idle' || hasFocusedBlock || effectiveSelectedRootId != null
  const author = identity.userId ? comments.authors.get(identity.userId) : undefined

  return {
    ports,
    editor,
    doc,
    baseOutlineItems,
    requestedFoldedHeadingIds,
    foldedHeadingIds,
    headingAnchors,
    blocks,
    projection,
    threads,
    resolvedThreads,
    highlights,
    outlineItems,
    outlineOpen: outlineItems.length > 0 && isOutlineOpen(model.panel),
    commentRailOpen: isCommentRailOpen(model.panel, railInteractionActive),
    sectionRanges,
    visibleBlocks,
    anchorBlocks,
    composeBlock,
    composeRange,
    pendingBlock,
    pendingRange,
    hasPendingRange,
    keyboardRange,
    hostEscapeReady,
    selectionToolbar,
    composer,
    effectiveSelectedRootId,
    effectiveReplyComposerRootId,
    railInteractionActive,
    hasFocusedBlock,
    targetActive,
    author,
    // The hook's `getActiveRootIds`, read when the highlights are pushed (at commit), not when this is derived.
    activeRootIds: (): Set<string> => {
      const focusState = useArtifactCommentFocusStore.getState()
      const ids = new Set<string>()
      if (effectiveSelectedRootId) {
        ids.add(effectiveSelectedRootId)
      }
      if (focusState.hoveredRootId && projection?.rootIds.has(focusState.hoveredRootId)) {
        ids.add(focusState.hoveredRootId)
      }
      return ids
    },
  }
}
type Derived = ReturnType<typeof derive>

// ---------------------------------------------------------------------------------------------------------------------
// Persistence: what the hook awaited. They persist and toast; the composers dismiss themselves once they persisted.
// ---------------------------------------------------------------------------------------------------------------------

// Task-scoped (authenticated) writes stamp organization, task and author on the optimistic row, so they wait for auth.
// Share-link writes carry no task scope; the server derives it and the adapter collects guest identity.
const writesReady = (ports: ArtifactControllerPortsUi): boolean =>
  ports.identity.taskId === undefined || (!!ports.identity.organizationId && !!ports.identity.userId)

const isAbort = (error: unknown): boolean => error instanceof DOMException && error.name === 'AbortError'

const persistVerdict = async (
  ports: ArtifactControllerPortsUi,
  anchor: AnchorV2,
  kind: 'deletion' | 'approval',
  contentText: string,
): Promise<void> => {
  if (!writesReady(ports)) {
    return
  }
  const { identity } = ports
  try {
    await ports.persistence.createComment({
      id: uuidv7(),
      organizationId: identity.organizationId,
      resourceOwnerUserId: identity.resourceOwnerUserId,
      taskId: identity.taskId,
      createdByUserId: identity.userId,
      artifactId: identity.artifactId,
      contentText,
      anchorJson: anchor,
      kind,
    })
  } catch {
    toast.error('Failed to add feedback', { duration: 5000, closeButton: true })
  }
}

const removeVerdict = async (ports: ArtifactControllerPortsUi, commentId: string): Promise<void> => {
  try {
    await ports.persistence.deleteComment({ commentId })
  } catch {
    toast.error('Failed to remove feedback', { duration: 5000, closeButton: true })
  }
}

// The hook's `submitReply` without its `closeReplyComposer()`: resolves true on confirm.
export const submitArtifactReply = async (
  ports: ArtifactControllerPortsUi,
  rootCommentId: string,
  contentText: string,
): Promise<boolean> => {
  if (!writesReady(ports)) {
    return false
  }
  const { identity } = ports
  try {
    await ports.persistence.createReply({
      id: uuidv7(),
      artifactId: identity.artifactId,
      rootCommentId,
      contentText,
      organizationId: identity.organizationId,
      resourceOwnerUserId: identity.resourceOwnerUserId,
      taskId: identity.taskId,
      createdByUserId: identity.userId,
    })
    return true
  } catch (error) {
    if (isAbort(error)) {
      return false
    }
    toast.error('Failed to add reply', { duration: 5000, closeButton: true })
    return false
  }
}

// The hook's `submitComment` without its `dismissComposer()`: resolves true on confirm.
export const submitArtifactComment = async (
  ports: ArtifactControllerPortsUi,
  submission: BlockCommentSubmission,
): Promise<boolean> => {
  if (!writesReady(ports)) {
    return false
  }
  const { identity } = ports
  try {
    await ports.persistence.createComment({
      id: uuidv7(),
      organizationId: identity.organizationId,
      resourceOwnerUserId: identity.resourceOwnerUserId,
      taskId: identity.taskId,
      createdByUserId: identity.userId,
      artifactId: identity.artifactId,
      contentText: submission.contentText,
      contentJson: submission.contentJson,
      anchorJson: submission.anchor,
      // The block/range composer always writes free-form feedback; typed verdicts go through the instant verdict instead.
      kind: 'comment',
    })
    toast.success('Comment added', { duration: 3000, closeButton: true })
    return true
  } catch (error) {
    if (isAbort(error)) {
      return false
    }
    toast.error('Failed to add comment', { duration: 5000, closeButton: true })
    return false
  }
}

const applyResolution = async (
  ports: ArtifactControllerPortsUi,
  commentId: string,
  isResolved: boolean,
): Promise<void> => {
  try {
    await ports.persistence.resolveComment({ commentId, isResolved })
  } catch {
    toast.error(isResolved ? 'Failed to resolve thread' : 'Failed to reopen thread', {
      duration: 5000,
      closeButton: true,
    })
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------------------------------

type ControllerEffect = () => void

// The imperative editor, store, port and DOM work a handler did inline. They run after the Model changed, in order.
const RunControllerEffects = Command.make(
  'ui/RunArtifactControllerEffects',
  { args: { effects: opaque<ReadonlyArray<ControllerEffect>>() } },
  ({ effects }) =>
    Effect.sync(() => {
      for (const run of effects) {
        run()
      }
      return Component.noop
    }),
)

const PersistVerdict = Command.make(
  'ui/PersistArtifactVerdict',
  {
    args: {
      ports: opaque<ArtifactControllerPortsUi>(),
      anchor: opaque<AnchorV2>(),
      kind: Schema.Literals(['deletion', 'approval']),
      contentText: Schema.String,
    },
  },
  ({ ports, anchor, kind, contentText }) =>
    Effect.promise(() => persistVerdict(ports, anchor, kind, contentText)).pipe(Effect.as(Component.noop)),
)

const RemoveVerdict = Command.make(
  'ui/RemoveArtifactVerdict',
  { args: { ports: opaque<ArtifactControllerPortsUi>(), commentId: Schema.String } },
  ({ ports, commentId }) => Effect.promise(() => removeVerdict(ports, commentId)).pipe(Effect.as(Component.noop)),
)

const PersistReplyVerdict = Command.make(
  'ui/PersistArtifactReplyVerdict',
  { args: { ports: opaque<ArtifactControllerPortsUi>(), rootCommentId: Schema.String, contentText: Schema.String } },
  ({ ports, rootCommentId, contentText }) =>
    Effect.promise(() => submitArtifactReply(ports, rootCommentId, contentText)).pipe(
      Effect.map((persisted) => (persisted ? ArtifactControllerMessage.SucceededPersistReply() : Component.noop)),
    ),
)

const ApplyResolution = Command.make(
  'ui/ApplyArtifactResolution',
  { args: { ports: opaque<ArtifactControllerPortsUi>(), commentId: Schema.String, isResolved: Schema.Boolean } },
  ({ ports, commentId, isResolved }) =>
    Effect.promise(() => applyResolution(ports, commentId, isResolved)).pipe(Effect.as(Component.noop)),
)

const searchStorageOf = (editor: Editor | null): ArtifactSearchStorage | undefined =>
  (editor?.storage as { artifactSearch?: ArtifactSearchStorage } | undefined)?.artifactSearch

const ApplySearchQuery = Command.make(
  'ui/ApplyArtifactSearchQuery',
  { args: { editor: opaque<Editor | null>(), query: Schema.String } },
  ({ editor, query }) =>
    Effect.sync(() => {
      editor?.commands.setSearchQuery(query)
      const storage = searchStorageOf(editor)
      return ArtifactControllerMessage.CompletedSearchQuery({
        index: storage?.activeIndex ?? 0,
        total: storage?.matches.length ?? 0,
      })
    }),
)

const MoveSearch = Command.make(
  'ui/MoveArtifactSearch',
  { args: { editor: opaque<Editor | null>(), delta: Schema.Literals([1, -1]) } },
  ({ editor, delta }) =>
    Effect.sync(() => {
      const storage = searchStorageOf(editor)
      if (!editor?.view || !storage || storage.matches.length === 0) {
        return Component.noop
      }
      const next = (storage.activeIndex + delta + storage.matches.length) % storage.matches.length
      editor.commands.setSearchIndex(next)
      const match = storage.matches[next]
      return ArtifactControllerMessage.CompletedMoveSearch({ index: next, matchFrom: match?.from ?? null })
    }),
)

// `scrollPage`'s first half: scroll, then pick the block at the activation line, which `focusBlock` takes from there.
const ScrollPage = Command.make(
  'ui/ScrollArtifactPage',
  {
    args: {
      runtime: opaque<ControllerRuntime>(),
      editor: opaque<Editor | null>(),
      blocks: opaque<NavigableBlock[]>(),
      direction: Schema.Literals([1, -1]),
    },
  },
  ({ runtime, editor, blocks, direction }) =>
    Effect.sync(() => {
      const scrollEl = runtime.scrollEl
      const view = editor?.view
      if (!scrollEl || !view || blocks.length === 0) {
        return Component.noop
      }
      scrollEl.scrollTop += direction * scrollEl.clientHeight
      const geometries = buildSeedGeometries(view, blocks, scrollEl)
      const blockId = pickSeedBlockId(geometries, ACTIVATION_LINE_PX, null)
      return ArtifactControllerMessage.CompletedScrollPage({ blockId })
    }),
)

const ViewerRef = Html.ref('ArtifactController.viewer', 'div')
const silent = () => Component.noop

// ---------------------------------------------------------------------------------------------------------------------
// Mounts
// ---------------------------------------------------------------------------------------------------------------------

// Holds the element in a holder the Commands read: `railRef` and `searchInputRef`.
const HoldArtifactElement = Mount.makeStream(
  'HoldArtifactElement',
  { args: { holder: opaque<ElementHolder>() } },
  (node: HTMLElement, { holder }) =>
    Stream.callback<never>(
      Effect.fnUntraced(function* () {
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            holder.current = node
          }),
          () =>
            Effect.sync(() => {
              if (holder.current === node) {
                holder.current = null
              }
            }),
        )
      }),
    ),
)

const DocumentScrollEvent = Schema.Union([
  Schema.Struct({ type: Schema.Literal('layout') }),
  Schema.Struct({ type: Schema.Literal('presentation') }),
  Schema.Struct({ type: Schema.Literal('focus'), blockId: Schema.String }),
])

// The document's scroll element: the hook's `documentScrollRef` (reading restoration, then the active outline section).
const ObserveArtifactDocument = Mount.makeStream(
  'ObserveArtifactDocument',
  {
    args: {
      runtime: opaque<ControllerRuntime>(),
      editor: opaque<Editor | null>(),
      outlineItems: opaque<OutlineItem[]>(),
      doc: opaque<ProseDoc | null>(),
    },
  },
  (node: HTMLElement, args, changes) =>
    Stream.callback<typeof DocumentScrollEvent.Type>(
      Effect.fnUntraced(function* (queue) {
        const { runtime } = args
        let latestDoc = args.doc
        let suppressions = 0
        const held = yield* Effect.acquireRelease(
          Effect.sync(() => {
            runtime.restoration.connect((event) => {
              Queue.offerUnsafe(queue, event)
            })
            runtime.restoration.attach(node)
            runtime.scrollEl = node
            const tracker = trackOutlineScroll(node, {
              editor: args.editor,
              outlineItems: args.outlineItems,
              suppressions,
            })
            runtime.suppressScrollTracking = () => {
              suppressions += 1
              tracker.update({ editor: args.editor, outlineItems: args.outlineItems, suppressions })
            }
            return tracker
          }),
          (tracker) =>
            Effect.sync(() => {
              tracker.dispose()
              runtime.suppressScrollTracking = null
              runtime.scrollEl = null
              runtime.restoration.detach()
            }),
        )
        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => {
            held.update({ editor: next.editor, outlineItems: next.outlineItems, suppressions })
            if (next.doc !== latestDoc) {
              latestDoc = next.doc
              runtime.restoration.attach(node)
            }
          }),
        ).pipe(Effect.forkScoped)
      }),
    ),
)

// What `syncHighlights` pushed into the editor on every commit, with the data it read.
interface SyncJob {
  readonly runtime: ControllerRuntime
  readonly editor: Editor | null
  readonly sectionRanges: SectionRanges
  readonly foldedHeadingIds: ReadonlySet<string>
  readonly requestedFoldedHeadingIds: ReadonlySet<string>
  readonly foldPort: ArtifactControllerPortsUi['folds']
  readonly projection: Projection | null
  readonly activeRootIds: () => Set<string>
  readonly listenerLatest: ListenerLatest
}

const SyncEvent = Schema.Struct({ ids: opaque<ReadonlySet<string>>() })

// The hook's two hidden-span callback refs (`syncHighlights`, `syncScrollRestoration`): they ran on every commit.
const SyncArtifactController = Mount.makeStream(
  'SyncArtifactController',
  { args: { job: opaque<SyncJob>() } },
  (_node: HTMLElement, args, changes) =>
    Stream.callback<typeof SyncEvent.Type>(
      Effect.fnUntraced(function* (queue) {
        const apply = ({ job }: { readonly job: SyncJob }) => {
          const { editor } = job
          if (
            job.requestedFoldedHeadingIds.size !== job.foldedHeadingIds.size ||
            [...job.requestedFoldedHeadingIds].some((headingId) => !job.foldedHeadingIds.has(headingId))
          ) {
            if (job.foldPort) {
              job.foldPort.setFoldedHeadingIds(job.foldedHeadingIds)
            } else {
              Queue.offerUnsafe(queue, { ids: job.foldedHeadingIds })
            }
          }
          if (editor?.view && !editor.isDestroyed) {
            setSectionFolding(editor.view, job.sectionRanges, job.foldedHeadingIds)
          }
          job.runtime.listenerLatest = job.listenerLatest
          if (editor?.view && job.projection && !editor.isDestroyed) {
            setCommentHighlightProjection(editor.view, job.projection.highlights, job.activeRootIds())
          }
          job.runtime.restoration.syncCommit()
        }
        apply(args)
        yield* Stream.runForEach(changes, (next) => Effect.sync(() => apply(next))).pipe(Effect.forkScoped)
      }),
    ),
)

// ---------------------------------------------------------------------------------------------------------------------
// Streams of the Subscriptions
// ---------------------------------------------------------------------------------------------------------------------

type Message = ArtifactControllerMessage
const Msg = ArtifactControllerMessage

// The hook's mount effect: reset the module-level stores, record the mount, record the unmount.
const lifecycleStream = (runtime: ControllerRuntime, ports: ArtifactControllerPortsUi): Stream.Stream<Message> =>
  Stream.callback<Message>(
    Effect.fnUntraced(function* () {
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          ports.trace?.record('controller-mount', { instanceId: ports.traceInstanceId })
          // The focus/outline stores are module-level singletons; reset them so a new controller starts clean. Two
          // simultaneously mounted viewers of one artifact intentionally share the transient selection afterwards.
          useArtifactCommentFocusStore.setState({ selectedRootId: null, hoveredRootId: null })
          useActiveOutlineStore.setState({ activeHeadingId: null })
        }),
        () =>
          Effect.sync(() => {
            const latest = runtime.restorationLatest.ports
            latest.trace?.record('controller-unmount', { instanceId: latest.traceInstanceId })
          }),
      )
    }),
  )

// The editor, created once; later artifact writes go through `ChangedContent`. Every doc-changing transaction reports its doc.
const editorStream = (runtime: ControllerRuntime, options: MarkdownViewerV2EditorOptions): Stream.Stream<Message> =>
  Stream.callback<Message>(
    Effect.fnUntraced(function* (queue) {
      const editor = yield* Effect.acquireRelease(
        Effect.sync(
          () =>
            // SAFETY: the core Editor is the React Editor minus members this port never reads, as in the sibling ports.
            createMarkdownViewerV2Editor(options, (result, selectionEditor, source) =>
              runtime.onSelection?.(result, selectionEditor as Editor, source),
            ) as Editor,
        ),
        (created) => Effect.sync(() => created.destroy()),
      )
      const onUpdate = () => {
        Queue.offerUnsafe(queue, Msg.UpdatedDoc({ doc: editor.state.doc }))
      }
      yield* Effect.acquireRelease(
        Effect.sync(() => editor.on('update', onUpdate)),
        () => Effect.sync(() => editor.off('update', onUpdate)),
      )
      Queue.offerUnsafe(queue, Msg.CreatedEditor({ editor }))
    }),
  )

const selectionStream = (runtime: ControllerRuntime): Stream.Stream<Message> =>
  Stream.callback<Message>(
    Effect.fnUntraced(function* (queue) {
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          runtime.onSelection = (result, editor, source) => {
            Queue.offerUnsafe(queue, Msg.ReceivedSelection({ result, editor, source }))
          }
        }),
        () =>
          Effect.sync(() => {
            runtime.onSelection = null
          }),
      )
    }),
  )

// Thread-selection Escape + outside-click clear. Registered FIRST, so its capture-phase Escape runs before the block-focus
// Escape and consumes the event when a thread is selected.
const threadSelectionStream = (runtime: ControllerRuntime): Stream.Stream<Message> =>
  Stream.callback<Message>(
    Effect.fnUntraced(function* (queue) {
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          const onKeyDownCapture = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') {
              return
            }
            const latest = runtime.listenerLatest
            if (!latest.navigationEnabled) {
              return
            }
            if (latest.effectiveSelectedRootId == null) {
              return
            }
            const target = event.target instanceof HTMLElement ? event.target : null
            if (target && (isEditableTarget(target) || target.closest('[role="dialog"]'))) {
              return
            }
            event.preventDefault()
            event.stopImmediatePropagation()
            Queue.offerUnsafe(queue, Msg.ClearedSelectedThread())
          }
          const onMouseDown = (event: MouseEvent) => {
            if (runtime.listenerLatest.effectiveSelectedRootId == null) {
              return
            }
            // Element, not HTMLElement: icon clicks target SVG nodes.
            const target = event.target instanceof Element ? event.target : null
            if (
              target?.closest(
                '.artifact-viewer-v2-review-rail, .artifact-viewer-v2-comment-gutter-item, .artifact-viewer-v2-approximate-marker-pill, .artifact-viewer-v2-block-commented, .artifact-viewer-v2-block-composer',
              )
            ) {
              return
            }
            Queue.offerUnsafe(queue, Msg.ClearedSelectedThread())
          }
          document.addEventListener('keydown', onKeyDownCapture, true)
          document.addEventListener('mousedown', onMouseDown)
          return () => {
            document.removeEventListener('keydown', onKeyDownCapture, true)
            document.removeEventListener('mousedown', onMouseDown)
          }
        }),
        (remove) => Effect.sync(remove),
      )
    }),
  )

// Focus-follows-mouse (passive pointermove).
const pointerStream = (runtime: ControllerRuntime): Stream.Stream<Message> =>
  Stream.callback<Message>(
    Effect.fnUntraced(function* (queue) {
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          const onPointerMove = (event: PointerEvent) => {
            runtime.pointer = { x: event.clientX, y: event.clientY }
            if (!runtime.listenerLatest.navigationEnabled) {
              return
            }

            const target = event.target instanceof Element ? event.target : null
            if (target?.closest('[data-artifact-focus-hotkey-rail]')) {
              return
            }

            if (runtime.focusSource === 'keyboard') {
              const anchor = runtime.keyboardPointer
              if (anchor == null) {
                runtime.keyboardPointer = runtime.pointer
                return
              }
              if (
                Math.abs(event.clientX - anchor.x) <= MOUSE_MOVE_THRESHOLD_PX &&
                Math.abs(event.clientY - anchor.y) <= MOUSE_MOVE_THRESHOLD_PX
              ) {
                return
              }
              runtime.focusSource = 'mouse'
              runtime.listenerLatest.setLastNavWasHotkey(false)
            }

            const latest = runtime.listenerLatest
            const view = latest.editor?.view
            if (!view) {
              return
            }
            const hoveredId = resolveHoveredBlockId(view, latest.visibleBlocks, runtime.scrollEl, runtime.pointer)
            if (hoveredId == null || hoveredId === latest.focusedBlockId) {
              return
            }
            Queue.offerUnsafe(queue, Msg.FocusedBlockUnderPointer({ blockId: hoveredId }))
          }
          document.addEventListener('pointermove', onPointerMove, { passive: true })
          return () => document.removeEventListener('pointermove', onPointerMove)
        }),
        (remove) => Effect.sync(remove),
      )
    }),
  )

// Block-focus / pending-range Escape (capture). Runs after the thread-select listener, before higher-level viewer Escape.
const escapeStream = (runtime: ControllerRuntime): Stream.Stream<Message> =>
  Stream.callback<Message>(
    Effect.fnUntraced(function* (queue) {
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          const onKeyDownCapture = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') {
              return
            }
            const latest = runtime.listenerLatest
            if (!latest.navigationEnabled) {
              return
            }
            const target = event.target instanceof HTMLElement ? event.target : null
            if (target && (isEditableTarget(target) || target.closest('[role="dialog"]'))) {
              return
            }
            if (latest.hostEscapeReady) {
              return
            }

            latest.setLastNavWasHotkey(false)

            if (latest.hasPendingRange) {
              event.preventDefault()
              event.stopImmediatePropagation()
              Queue.offerUnsafe(queue, Msg.EscapedPendingRange())
              return
            }
            if (latest.focusedBlockId == null) {
              return
            }
            event.preventDefault()
            event.stopImmediatePropagation()
            Queue.offerUnsafe(queue, Msg.EscapedBlockFocus())
          }
          document.addEventListener('keydown', onKeyDownCapture, true)
          return () => document.removeEventListener('keydown', onKeyDownCapture, true)
        }),
        (remove) => Effect.sync(remove),
      )
    }),
  )

// ---------------------------------------------------------------------------------------------------------------------
// Work: what one `update` accumulates, the way the hook's handlers mutated state and ran effects in sequence.
// ---------------------------------------------------------------------------------------------------------------------

type ControllerCommand =
  | ReturnType<typeof PersistVerdict.make>
  | ReturnType<typeof RemoveVerdict.make>
  | ReturnType<typeof PersistReplyVerdict.make>
  | ReturnType<typeof ApplyResolution.make>
  | ReturnType<typeof ApplySearchQuery.make>
  | ReturnType<typeof MoveSearch.make>
  | ReturnType<typeof ScrollPage.make>
  | ReturnType<typeof HtmlCommand.focus<HTMLDivElement, Message | typeof Component.noop>>

interface Work {
  model: ControllerModel
  readonly props: ControllerProps
  readonly d: Derived
  readonly effects: ControllerEffect[]
  readonly commands: ControllerCommand[]
}

const begin = (model: ControllerModel, props: ControllerProps): Work => ({
  model,
  props,
  d: derive(model, props),
  effects: [],
  commands: [],
})

const patch = (w: Work, fields: Partial<ControllerModel>) => {
  w.model = { ...w.model, ...fields }
}

const effect = (w: Work, run: ControllerEffect) => {
  w.effects.push(run)
}

type ControllerStep = Component.Step<ControllerModel, Message, typeof ArtifactControllerEvents.Type>

const finish = ($: ControllerStep, w: Work): ControllerStep => {
  const withEffects =
    w.effects.length > 0 ? $.set(w.model).run(RunControllerEffects.make({ effects: w.effects })) : $.set(w.model)
  return w.commands.length > 0 ? withEffects.run(...w.commands) : withEffects
}

const setRail = (w: Work, open: boolean) => {
  patch(w, { panel: reducePanelVisibility(w.model.panel, { type: 'set-comment-rail', open }) })
}

const markNavHotkey = (w: Work) => effect(w, () => w.d.ports.focus.setLastNavWasHotkey(true))
const clearNavHotkey = (w: Work) => effect(w, () => w.d.ports.focus.setLastNavWasHotkey(false))

const setFocusedBlockId = (w: Work, id: string | null) => patch(w, { focusedBlockId: id })

const setSelectedRootId = (w: Work, id: string | null) => {
  effect(w, () => useArtifactCommentFocusStore.setState({ selectedRootId: id }))
  patch(w, { selectedRootId: id })
}

const setHoveredRootId = (w: Work, id: string | null) => {
  effect(w, () => useArtifactCommentFocusStore.setState({ hoveredRootId: id }))
}

const dispatchActive = (w: Work, ids: Iterable<string>) => {
  const editor = w.model.editor
  const rootIds = [...ids]
  effect(w, () => {
    if (editor?.view) {
      setActiveCommentHighlights(editor.view, rootIds)
    }
  })
}

const setKeyboardFocus = (w: Work, pos: number | null) => {
  const editor = w.model.editor
  effect(w, () => {
    if (editor?.view) {
      setKeyboardBlockFocus(editor.view, pos)
    }
  })
}

const applyTargetOutcome = (w: Work, next: ReviewTargetOutcome) => {
  const editor = w.model.editor
  patch(w, { reviewTarget: next.state })
  if (next.decoration.kind === 'keep') {
    return
  }
  const decoration = next.decoration
  effect(w, () => {
    if (!editor?.view) {
      return
    }
    setPendingHighlight(editor.view, decoration.kind === 'range' ? { from: decoration.from, to: decoration.to } : null)
  })
}

// Review-target reducer wiring: the Model stores the discriminated state, ProseMirror applies only the decoration outcome.
const transitionTarget = (w: Work, event: ReviewTargetEvent): ReviewTargetOutcome => {
  const current = w.model.reviewTarget
  const next = transitionReviewTarget(current, event)
  if (current.phase !== 'composing' && next.state.phase === 'composing') {
    setRail(w, true)
  }
  applyTargetOutcome(w, next)
  return next
}

const clearRange = (w: Work) => transitionTarget(w, { type: 'dismiss' })

const updateFoldedHeadingIds = (w: Work, next: ReadonlySet<string>) => {
  const { folds } = w.d.ports
  if (folds) {
    effect(w, () => folds.setFoldedHeadingIds(next))
  } else {
    patch(w, { localFoldedHeadingIds: new Set(next) })
  }
}

const applyFolding = (w: Work, next: ReadonlySet<string>) => {
  const editor = w.model.editor
  const ranges = w.d.sectionRanges
  effect(w, () => {
    if (editor?.view) {
      setSectionFolding(editor.view, ranges, next)
    }
  })
}

const toggleFold = (w: Work, id: string, folded: boolean) => {
  const { sectionRanges, foldedHeadingIds } = w.d
  if (folded) {
    const section = sectionRanges.find((candidate) => candidate.id === id)
    if (section) {
      transitionTarget(w, {
        type: 'fold',
        hiddenBlockIds: new Set(section.descendantBlocks.map((block) => block.id)),
        hiddenRanges: section.descendantBlocks.map((block) => ({ from: block.pos, to: block.end })),
      })
    }
  }
  const next = new Set(foldedHeadingIds)
  if (folded) {
    next.add(id)
  } else {
    next.delete(id)
  }
  updateFoldedHeadingIds(w, next)
  applyFolding(w, next)
}

// Unfold several sections atomically as a keyboard range steps into them.
const unfoldHeadings = (w: Work, ids: string[]) => {
  if (ids.length === 0) {
    return
  }
  const next = new Set(w.d.foldedHeadingIds)
  for (const id of ids) {
    next.delete(id)
  }
  updateFoldedHeadingIds(w, next)
  applyFolding(w, next)
}

const captureSnapshot = (w: Work, keyboardBlockId?: string, force?: boolean) => {
  const runtime = w.model.runtime
  effect(w, () => runtime.restoration.capture(keyboardBlockId, force))
}

// `focusBlock`: keyboard focus on a block, with the scroll its caller asked for.
const focusBlock = (w: Work, block: NavigableBlock, scroll: 'comfort' | 'top' | 'bottom' | 'none') => {
  const { editor, runtime } = w.model
  const view = editor?.view
  if (!view) {
    return
  }

  if (w.d.hasPendingRange) {
    clearRange(w)
  }
  setSelectedRootId(w, null)
  setHoveredRootId(w, null)
  dispatchActive(w, [])
  markNavHotkey(w)
  effect(w, () => {
    runtime.focusSource = 'keyboard'
    runtime.keyboardPointer = runtime.pointer
  })
  setFocusedBlockId(w, block.id)
  effect(w, () => setActiveHeadingId(block.sectionId))
  setKeyboardFocus(w, block.pos)
  effect(w, () => runtime.suppressScrollTracking?.())

  effect(w, () => {
    const scrollEl = runtime.scrollEl
    if (scrollEl && scroll !== 'none') {
      if (scroll === 'top') {
        scrollEl.scrollTo({ top: 0 })
      } else if (scroll === 'bottom') {
        scrollEl.scrollTo({ top: scrollEl.scrollHeight })
      } else {
        const dom = view.nodeDOM(block.pos)
        if (dom instanceof HTMLElement) {
          scrollBlockIntoViewWithComfort(scrollEl, dom)
        }
      }
    }
    runtime.restoration.capture(block.id, true)
  })
}

const moveFocus = (w: Work, direction: 1 | -1) => {
  const { editor, runtime, focusedBlockId } = w.model
  const view = editor?.view
  const { visibleBlocks } = w.d
  if (!view || visibleBlocks.length === 0) {
    return
  }
  const currentIndex = focusedBlockId == null ? -1 : visibleBlocks.findIndex((b) => b.id === focusedBlockId)
  const nextIndex =
    currentIndex === -1
      ? deriveStartingIndex(view, visibleBlocks, runtime.scrollEl, runtime.pointer)
      : Math.min(visibleBlocks.length - 1, Math.max(0, currentIndex + direction))
  const next = visibleBlocks[nextIndex]
  if (!next) {
    return
  }
  focusBlock(w, next, 'comfort')
}

const extendRange = (w: Work, direction: 1 | -1) => {
  const { editor, runtime, focusedBlockId } = w.model
  const view = editor?.view
  const { blocks, visibleBlocks, keyboardRange, sectionRanges, foldedHeadingIds } = w.d
  if (!view || blocks.length === 0) {
    return
  }
  setSelectedRootId(w, null)
  setHoveredRootId(w, null)
  dispatchActive(w, [])

  let anchorId: string
  let headId: string
  if (keyboardRange) {
    anchorId = keyboardRange.anchorId
    headId = keyboardRange.headId
  } else {
    const seedId =
      focusedBlockId ?? visibleBlocks[deriveStartingIndex(view, visibleBlocks, runtime.scrollEl, runtime.pointer)]?.id
    if (!seedId) {
      return
    }
    const started = startKeyboardRange(seedId)
    anchorId = started.anchorId
    headId = started.headId
  }

  const step = stepKeyboardRange({ anchorId, headId, allBlocks: blocks, sectionRanges, foldedHeadingIds, direction })
  const intent = buildKeyboardRangeIntent(view, step.selectedIds)
  const keyboard: KeyboardRangeState = step.state
  const targetOutcome = transitionTarget(w, {
    type: 'accept-keyboard',
    result: intent ? { status: 'valid', keyboard, intent } : { status: 'invalid' },
  })
  if (targetOutcome.state.phase === 'idle') {
    return
  }
  if (step.unfoldHeadingIds.length > 0) {
    unfoldHeadings(w, step.unfoldHeadingIds)
  }

  const headBlock = blocks.find((block) => block.id === step.state.headId)
  if (!headBlock) {
    return
  }
  markNavHotkey(w)
  effect(w, () => {
    runtime.focusSource = 'keyboard'
    runtime.keyboardPointer = runtime.pointer
  })
  setFocusedBlockId(w, headBlock.id)
  effect(w, () => setActiveHeadingId(headBlock.sectionId))
  setKeyboardFocus(w, headBlock.pos)
  effect(w, () => {
    runtime.suppressScrollTracking?.()
    const scrollEl = runtime.scrollEl
    const dom = view.nodeDOM(headBlock.pos)
    if (scrollEl && dom instanceof HTMLElement) {
      scrollBlockIntoViewWithComfort(scrollEl, dom)
    }
    runtime.restoration.capture(headBlock.id, true)
  })
}

const openReplyComposer = (w: Work, rootId: string) => {
  setRail(w, true)
  patch(w, { replyComposerRootId: rootId })
  setSelectedRootId(w, rootId)
  dispatchActive(w, [rootId])
}

// Resolve the exact V2 anchor to persist for a review target.
const anchorForTarget = (w: Work, target: ReviewTarget): AnchorV2 | null => {
  if (target.kind === 'range') {
    return target.intent.anchor
  }
  const editor = w.model.editor
  if (!editor?.view) {
    return null
  }
  const anchorBlocks = collectAnchorBlocks(editor.state.doc)
  const index = anchorBlocks.findIndex((block) => block.pos === target.from)
  return index === -1 ? null : createWholeBlockAnchor(anchorBlocks, index)
}

// Instant typed verdict (`d`/`a`, or toolbar Delete/Approve).
const submitVerdict = (w: Work, kind: 'deletion' | 'approval') => {
  const { visibleBlocks, highlights, ports } = w.d
  const fallbackBlock = visibleBlocks.find((candidate) => candidate.id === w.model.focusedBlockId)
  const outcome = transitionTarget(w, { type: 'submit-verdict', kind, fallbackBlock })
  if (!outcome.submit) {
    return
  }
  const target = outcome.submit.target
  // Preserve block focus so the next `j/k` steps from the acted-on block.
  const keepBlockFocus = () => {
    if (target.kind === 'block' && w.model.editor?.view) {
      setFocusedBlockId(w, target.blockId)
      setKeyboardFocus(w, target.from)
    }
  }
  // Idempotent per kind: re-issuing the same verdict adds no duplicate.
  const range = target.kind === 'block' ? target : { from: target.intent.from, to: target.intent.to }
  const descriptor = kind === 'deletion' ? DELETE_ACTION : APPROVE_ACTION
  if (verdictAlreadyPresent(highlights, range, kind)) {
    keepBlockFocus()
    return
  }
  const coveringRootId = pickThreadCoveringTarget(highlights, range)
  if (coveringRootId) {
    w.commands.push(
      PersistReplyVerdict.make({ ports, rootCommentId: coveringRootId, contentText: descriptor.contentText }),
    )
    keepBlockFocus()
    return
  }
  const anchor = anchorForTarget(w, target)
  if (!anchor) {
    return
  }
  w.commands.push(PersistVerdict.make({ ports, anchor, kind, contentText: descriptor.contentText }))
  keepBlockFocus()
}

// `z` — undo the most-recent stacked annotation-only verdict on the target. Free-text `comment` highlights are never matched.
const undoVerdict = (w: Work) => {
  const { visibleBlocks, pendingRange, highlights, ports } = w.d
  const block = visibleBlocks.find((candidate) => candidate.id === w.model.focusedBlockId)
  const range = pendingRange
    ? { from: pendingRange.from, to: pendingRange.to }
    : block
      ? { from: block.pos, to: block.end }
      : null
  if (!range) {
    return
  }
  const verdict = highlights
    .filter(
      (highlight) =>
        (highlight.kind === 'deletion' || highlight.kind === 'approval') &&
        highlight.from < range.to &&
        highlight.to > range.from,
    )
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))[0]
  if (!verdict) {
    return
  }
  w.commands.push(RemoveVerdict.make({ ports, commentId: verdict.rootCommentId }))
}

// Keyboard `c`: the review-rail analogue takes precedence — if a thread is selected/active, `c` opens THAT thread's reply
// composer. Otherwise `c` opens the document composer against range or focused block.
const composeFromKeyboard = (w: Work) => {
  const { visibleBlocks, effectiveSelectedRootId, pendingRange, pendingBlock, highlights } = w.d
  if (w.model.reviewTarget.phase === 'composing') {
    return
  }
  if (effectiveSelectedRootId != null) {
    openReplyComposer(w, effectiveSelectedRootId)
    return
  }
  const focusedBlock = visibleBlocks.find((candidate) => candidate.id === w.model.focusedBlockId)
  const target = pendingRange
    ? { from: pendingRange.from, to: pendingRange.to }
    : pendingBlock
      ? { from: pendingBlock.pos, to: pendingBlock.end }
      : focusedBlock
        ? { from: focusedBlock.pos, to: focusedBlock.end }
        : null
  const coveringRootId = target ? pickThreadCoveringTarget(highlights, target) : null
  if (coveringRootId) {
    if (w.model.reviewTarget.phase === 'pending') {
      clearRange(w)
    }
    openReplyComposer(w, coveringRootId)
    return
  }
  transitionTarget(w, { type: 'open-composer', fallbackBlock: focusedBlock })
}

const activateThread = (w: Work, rootId: string, reveal: 'rail' | 'document') => {
  const { editor, runtime } = w.model
  setSelectedRootId(w, rootId)
  dispatchActive(w, [rootId])
  if (reveal === 'rail') {
    setRail(w, true)
    effect(w, () => {
      const card = runtime.rail.current?.querySelector(`[data-thread-root-id="${CSS.escape(rootId)}"]`)
      card?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    })
    return
  }
  const thread = w.d.threads.find((candidate) => candidate.root.id === rootId)
  effect(w, () => {
    if (!thread || !editor?.view) {
      return
    }
    if (thread.placement.status !== 'resolved') {
      approximateTarget(editor.view, thread)?.element.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }
    const nodeDom = editor.view.nodeDOM(thread.placement.from)
    const dom = nodeDom instanceof HTMLElement ? nodeDom : elementAtPos(editor.view, thread.placement.from)
    dom?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  })
}

// Deep-link document reveal: transient scroll + one short emphasis on the linked thread's anchored block. Deliberately does
// NOT touch selected/hovered thread focus or keyboard block focus.
const revealThreadInDocument = (w: Work, rootId: string) => {
  const view = w.model.editor?.view
  const thread = w.d.threads.find((candidate) => candidate.root.id === rootId)
  if (!view || !thread) {
    return
  }
  effect(w, () => {
    if (thread.placement.status !== 'resolved') {
      const target = approximateTarget(view, thread)
      if (target?.marker) {
        revealDeepLinkTarget(target.element)
      } else {
        target?.element.scrollIntoView({ behavior: 'auto', block: 'center' })
      }
      return
    }
    const nodeDom = view.nodeDOM(thread.placement.from)
    const dom = nodeDom instanceof HTMLElement ? nodeDom : elementAtPos(view, thread.placement.from)
    if (dom) {
      revealDeepLinkTarget(dom)
    }
  })
}

// Reconcile the editor's document with the artifact's content. The editor reads `content` only when it is created, so later
// writes are swapped into the live editor: the comment rail, its filter, reply drafts and scroll survive agent edits. A
// pending or composing target is held by document position, which the new text can shift, so dismiss it first.
const reconcileContent = (w: Work) => {
  const { editor } = w.model
  const content = w.props.ports.document.content
  if (!editor || editor.isDestroyed || w.model.appliedContent === content) {
    return
  }
  patch(w, { appliedContent: content })
  transitionTarget(w, { type: 'dismiss' })
  effect(w, () => replaceEditorMarkdown(editor, content))
}

const handleHeadingLinkNavigate = (w: Work, headingId: string): boolean => {
  const { headingAnchors, blocks, sectionRanges, foldedHeadingIds } = w.d
  const { editor } = w.model
  const heading = headingAnchors.find((candidate) => candidate.id === headingId)
  const view = editor?.view
  if (!heading || !view) {
    return false
  }
  const block = blocks.find((candidate) => candidate.pos === heading.pos)
  if (!block) {
    return false
  }
  unfoldHeadings(w, getFoldedHeadingIdsContainingPosition(block.pos, sectionRanges, foldedHeadingIds))
  setFocusedBlockId(w, block.id)
  effect(w, () => {
    setActiveHeadingId(block.sectionId)
  })
  setKeyboardFocus(w, block.pos)
  const runtime = w.model.runtime
  effect(w, () => {
    runtime.suppressScrollTracking?.()
    requestAnimationFrame(() => {
      if (editor.isDestroyed) {
        return
      }
      const headingDom = view.nodeDOM(block.pos)
      if (headingDom instanceof HTMLElement) {
        headingDom.scrollIntoView({ behavior: 'auto', block: 'start' })
      }
    })
  })
  return true
}

const handleOutlineItemClick = (w: Work, item: OutlineItem) => {
  const { editor, runtime } = w.model
  effect(w, () => setActiveHeadingId(item.id))
  const view = editor?.view
  if (!view) {
    return
  }
  const headingBlock = w.d.blocks.find((block) => block.pos === item.pos)
  if (headingBlock) {
    setFocusedBlockId(w, headingBlock.id)
    setKeyboardFocus(w, headingBlock.pos)
  }
  effect(w, () => {
    const headingDom = view.nodeDOM(item.pos)
    if (headingDom instanceof HTMLElement) {
      runtime.suppressScrollTracking?.()
      headingDom.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  })
}

const openSearch = (w: Work) => {
  const runtime = w.model.runtime
  patch(w, { searchOpen: true })
  effect(w, () => {
    requestAnimationFrame(() => {
      const input = runtime.searchInput.current
      if (input instanceof HTMLInputElement) {
        input.focus()
        input.select()
      }
    })
  })
}

const closeSearch = (w: Work) => {
  const editor = w.model.editor
  patch(w, { searchOpen: false, searchQuery: '', searchIndex: 0, searchTotal: 0 })
  effect(w, () => editor?.commands.clearSearch())
  w.commands.push(HtmlCommand.focus(ViewerRef, silent))
}

// The consumer-visible hotkey registrations.
interface HotkeyRegistration {
  readonly name: ControllerHotkeyName
  readonly keys: string | readonly string[]
  readonly scopes: readonly string[]
  readonly enabled: boolean
  readonly formTags: boolean
  readonly ignoreEventWhen?: ((event: KeyboardEvent) => boolean) | undefined
}

const searchTargetAllowed = (runtime: ControllerRuntime, event: KeyboardEvent): boolean => {
  const target = event.target instanceof HTMLElement ? event.target : null
  return !target || target === runtime.searchInput.current || !isEditableTarget(target)
}

const hotkeyRegistrations = (model: ControllerModel, props: ControllerProps): HotkeyRegistration[] => {
  const { keyboard, focus } = props.ports
  const { documentScopes, toggleScopes, reviewScope, enabled, navigationEnabled, searchEnabled } = keyboard
  const { runtime } = model
  const hasFocusedBlock = model.focusedBlockId !== null
  const navigation = (name: ControllerHotkeyName, keys: string): HotkeyRegistration => ({
    name,
    keys,
    scopes: documentScopes,
    enabled: navigationEnabled,
    formTags: false,
  })
  const review = (name: ControllerHotkeyName, keys: string): HotkeyRegistration => ({
    name,
    keys,
    scopes: [reviewScope],
    enabled: navigationEnabled,
    formTags: false,
  })
  return [
    {
      name: 'openSearch',
      keys: ['meta+f', 'ctrl+f'],
      scopes: documentScopes,
      enabled: searchEnabled,
      formTags: true,
      ignoreEventWhen: (event) => !searchTargetAllowed(runtime, event),
    },
    {
      name: 'moveSearch',
      keys: ['meta+g', 'ctrl+g', 'meta+shift+g', 'ctrl+shift+g'],
      scopes: documentScopes,
      enabled: searchEnabled && model.searchOpen,
      formTags: true,
      ignoreEventWhen: (event) => !searchTargetAllowed(runtime, event),
    },
    { name: 'toggleOutline', keys: 'shift+o', scopes: toggleScopes, enabled, formTags: false },
    { name: 'toggleCommentRail', keys: 'shift+c', scopes: toggleScopes, enabled, formTags: false },
    navigation('foldSection', 'h'),
    navigation('unfoldSection', 'l'),
    navigation('nextBlock', 'j'),
    navigation('previousBlock', 'k'),
    navigation('pageDown', 'ctrl+d'),
    navigation('pageUp', 'ctrl+u'),
    navigation('firstBlock', 'g>g'),
    navigation('lastBlock', 'shift+g'),
    {
      name: 'toggleFocusHotkeys',
      keys: 'x',
      scopes: documentScopes,
      enabled: navigationEnabled && hasFocusedBlock && (focus.lastNavWasHotkey || model.focusHotkeysCollapsed),
      formTags: false,
    },
    navigation('extendRangeDown', 'shift+j'),
    navigation('extendRangeUp', 'shift+k'),
    { ...navigation('compose', 'c'), ignoreEventWhen: isCopyShortcut },
    // Instant typed verdicts, registered ONLY in the target-active review scope.
    review('deleteBlock', 'd'),
    review('approveBlock', 'a'),
    review('undoVerdict', 'z'),
    // `r` toggles resolution of the selected persisted root; it needs an open, in-feed thread selection.
    review('resolveThread', 'r'),
  ]
}

const pressHotkey = (w: Work, name: ControllerHotkeyName, shift: boolean) => {
  const d = w.d
  switch (name) {
    case 'openSearch':
      openSearch(w)
      return
    case 'moveSearch':
      w.commands.push(MoveSearch.make({ editor: w.model.editor, delta: shift ? -1 : 1 }))
      return
    case 'toggleOutline':
      toggleOutline(w)
      return
    case 'toggleCommentRail':
      setRail(w, !w.model.panel.commentRailOpen)
      return
    case 'foldSection': {
      markNavHotkey(w)
      if (d.hasPendingRange) {
        clearRange(w)
      }
      const block = d.visibleBlocks.find((candidate) => candidate.id === w.model.focusedBlockId)
      const section = d.sectionRanges.find((candidate) => candidate.id === block?.sectionId)
      if (!section || d.foldedHeadingIds.has(section.id)) {
        return
      }
      toggleFold(w, section.id, true)
      const heading = d.visibleBlocks.find((candidate) => candidate.pos === section.headingPos)
      if (heading) {
        const runtime = w.model.runtime
        effect(w, () => {
          runtime.focusSource = 'keyboard'
          runtime.keyboardPointer = runtime.pointer
        })
        setFocusedBlockId(w, heading.id)
        setKeyboardFocus(w, heading.pos)
        captureSnapshot(w, heading.id, true)
      }
      return
    }
    case 'unfoldSection': {
      markNavHotkey(w)
      if (d.hasPendingRange) {
        clearRange(w)
      }
      const block = d.visibleBlocks.find((candidate) => candidate.id === w.model.focusedBlockId)
      const section = d.sectionRanges.find((candidate) => candidate.id === block?.sectionId)
      if (section && d.foldedHeadingIds.has(section.id)) {
        toggleFold(w, section.id, false)
      }
      return
    }
    case 'nextBlock':
      moveFocus(w, 1)
      return
    case 'previousBlock':
      moveFocus(w, -1)
      return
    case 'pageDown':
      w.commands.push(
        ScrollPage.make({ runtime: w.model.runtime, editor: w.model.editor, blocks: d.visibleBlocks, direction: 1 }),
      )
      return
    case 'pageUp':
      w.commands.push(
        ScrollPage.make({ runtime: w.model.runtime, editor: w.model.editor, blocks: d.visibleBlocks, direction: -1 }),
      )
      return
    case 'firstBlock': {
      const first = d.visibleBlocks[0]
      if (first) {
        focusBlock(w, first, 'top')
      }
      return
    }
    case 'lastBlock': {
      const last = d.visibleBlocks.at(-1)
      if (last) {
        focusBlock(w, last, 'bottom')
      }
      return
    }
    case 'toggleFocusHotkeys':
      patch(w, { focusHotkeysCollapsed: !w.model.focusHotkeysCollapsed })
      return
    case 'extendRangeDown':
      extendRange(w, 1)
      return
    case 'extendRangeUp':
      extendRange(w, -1)
      return
    case 'compose':
      clearNavHotkey(w)
      composeFromKeyboard(w)
      return
    case 'deleteBlock':
      clearNavHotkey(w)
      submitVerdict(w, 'deletion')
      return
    case 'approveBlock':
      clearNavHotkey(w)
      submitVerdict(w, 'approval')
      return
    case 'undoVerdict':
      clearNavHotkey(w)
      undoVerdict(w)
      return
    case 'resolveThread':
      clearNavHotkey(w)
      if (d.effectiveSelectedRootId != null) {
        resolveThread(w, d.effectiveSelectedRootId)
      }
      return
  }
}

const toggleOutline = (w: Work) => {
  const preference = nextOutlinePreference(w.model.panel)
  patch(w, { panel: reducePanelVisibility(w.model.panel, { type: 'set-outline-preference', preference }) })
  const { outlinePreference } = w.d.ports
  effect(w, () => outlinePreference?.setPreference(preference))
}

// Resolve a whole thread. Clearing transient selection drops its highlight and active card WITHOUT touching the keyboard
// block cursor. The reprojection then moves the thread into `resolvedThreads`.
const resolveThread = (w: Work, rootCommentId: string) => {
  if (w.model.selectedRootId === rootCommentId) {
    setSelectedRootId(w, null)
    dispatchActive(w, [])
  }
  if (w.model.replyComposerRootId === rootCommentId) {
    patch(w, { replyComposerRootId: null })
  }
  w.commands.push(ApplyResolution.make({ ports: w.d.ports, commentId: rootCommentId, isResolved: true }))
}

// ---------------------------------------------------------------------------------------------------------------------
// The owner
// ---------------------------------------------------------------------------------------------------------------------

export const ArtifactController = Html.component({
  name: 'UiArtifactController',
  props: ControllerProps,
  model: ControllerModel,
  message: ArtifactControllerMessage,
  events: ArtifactControllerEvents,
  shares: { value: () => null, schema: Schema.Null, receives: REQUEST_TAGS },
  restore: false,
}).make({
  init: ($) => ({
    panel: initialPanelVisibility({
      presentation: $.props.ports.presentation,
      outlinePreference: $.props.ports.outlinePreference,
      commentRailDefaultOpen: $.props.ports.commentRailDefaultOpen,
    }),
    layoutRevision: 0,
    presentationChangeRevision: 0,
    focusHotkeysCollapsed: false,
    focusedBlockId: null,
    localFoldedHeadingIds: new Set<string>(),
    searchOpen: false,
    searchQuery: '',
    searchIndex: 0,
    searchTotal: 0,
    reviewTarget: idleReviewTarget(),
    selectedRootId: null,
    replyComposerRootId: null,
    editor: null,
    doc: null,
    appliedContent: $.props.ports.document.content,
    runtime: createRuntime($.props.ports),
  }),
  update: {
    ToggledOutline: ($) => {
      const w = begin($.model, $.props)
      toggleOutline(w)
      return finish($, w)
    },
    ClickedOutlineItem: ($, { item }) => {
      const w = begin($.model, $.props)
      handleOutlineItemClick(w, item)
      return finish($, w)
    },
    ToggledFold: ($, { headingId }) => {
      const w = begin($.model, $.props)
      toggleFold(w, headingId, !w.d.foldedHeadingIds.has(headingId))
      return finish($, w)
    },
    RequestedHeadingLinkNavigation: ($, { headingId }) => {
      const w = begin($.model, $.props)
      const found = handleHeadingLinkNavigate(w, headingId)
      return finish($, w).emit(ArtifactControllerEvents.ResolvedHeadingLinkNavigation({ headingId, found }))
    },
    ToggledFocusHotkeys: ($) => $.evolve({ focusHotkeysCollapsed: (collapsed) => !collapsed }),
    ToggledCommentRail: ($) => {
      const w = begin($.model, $.props)
      setRail(w, !w.model.panel.commentRailOpen)
      return finish($, w)
    },
    RequestedOpenCommentRail: ($) => {
      const w = begin($.model, $.props)
      setRail(w, true)
      return finish($, w)
    },
    // Mouse path: clicking a new commentable block opens its composer directly.
    RequestedCompose: ($, { block }) => {
      const w = begin($.model, $.props)
      setSelectedRootId(w, null)
      setHoveredRootId(w, null)
      dispatchActive(w, [])
      setFocusedBlockId(w, block.id)
      setKeyboardFocus(w, null)
      transitionTarget(w, { type: 'open-composer', fallbackBlock: block })
      return finish($, w)
    },
    // Toolbar Comment: open the range composer for the pending selection.
    ClickedCommentSelection: ($) => {
      const w = begin($.model, $.props)
      transitionTarget(w, { type: 'open-composer' })
      return finish($, w)
    },
    RequestedDismissSelection: ($) => {
      const w = begin($.model, $.props)
      clearRange(w)
      return finish($, w)
    },
    // Soft-close the composer while retaining its exact target and decoration.
    RequestedCloseComposer: ($) => {
      const w = begin($.model, $.props)
      transitionTarget(w, { type: 'close-composer' })
      return finish($, w)
    },
    // Fully dismiss the composer target, including its pending decoration.
    RequestedDismissComposer: ($) => {
      const w = begin($.model, $.props)
      clearRange(w)
      return finish($, w)
    },
    RequestedVerdict: ($, { kind }) => {
      const w = begin($.model, $.props)
      submitVerdict(w, kind)
      return finish($, w)
    },
    RequestedUndoVerdict: ($) => {
      const w = begin($.model, $.props)
      undoVerdict(w)
      return finish($, w)
    },
    RequestedActivateThread: ($, { rootId, reveal }) => {
      const w = begin($.model, $.props)
      activateThread(w, rootId, reveal)
      return finish($, w)
    },
    RequestedHoverThread: ($, { rootId }) => {
      const w = begin($.model, $.props)
      const { projection } = w.d
      setHoveredRootId(w, rootId)
      effect(w, () => {
        const ids = new Set<string>()
        const selectedId = useArtifactCommentFocusStore.getState().selectedRootId
        if (selectedId && projection?.rootIds.has(selectedId)) {
          ids.add(selectedId)
        }
        if (rootId) {
          ids.add(rootId)
        }
        const view = w.model.editor?.view
        if (view) {
          setActiveCommentHighlights(view, ids)
        }
      })
      return finish($, w)
    },
    RequestedRevealThread: ($, { rootId }) => {
      const w = begin($.model, $.props)
      revealThreadInDocument(w, rootId)
      return finish($, w)
    },
    RequestedOpenReplyComposer: ($, { rootId }) => {
      const w = begin($.model, $.props)
      openReplyComposer(w, rootId)
      return finish($, w)
    },
    // Soft-close the reply composer (the per-thread draft survives).
    RequestedCloseReplyComposer: ($) => $.evolve({ replyComposerRootId: null }),
    RequestedResolveThread: ($, { rootId }) => {
      const w = begin($.model, $.props)
      resolveThread(w, rootId)
      return finish($, w)
    },
    // Reopen a resolved thread; its root V2 decoration returns via the reprojection.
    RequestedReopenThread: ($, { rootId }) => {
      const w = begin($.model, $.props)
      w.commands.push(ApplyResolution.make({ ports: w.d.ports, commentId: rootId, isResolved: false }))
      return finish($, w)
    },
    RequestedOpenSearch: ($) => {
      const w = begin($.model, $.props)
      openSearch(w)
      return finish($, w)
    },
    RequestedCloseSearch: ($) => {
      const w = begin($.model, $.props)
      closeSearch(w)
      return finish($, w)
    },
    UpdatedSearchQuery: ($, { query }) => {
      const w = begin($.model, $.props)
      patch(w, { searchQuery: query })
      w.commands.push(ApplySearchQuery.make({ editor: w.model.editor, query }))
      return finish($, w)
    },
    RequestedNextSearchMatch: ($) => {
      const w = begin($.model, $.props)
      w.commands.push(MoveSearch.make({ editor: w.model.editor, delta: 1 }))
      return finish($, w)
    },
    RequestedPreviousSearchMatch: ($) => {
      const w = begin($.model, $.props)
      w.commands.push(MoveSearch.make({ editor: w.model.editor, delta: -1 }))
      return finish($, w)
    },
    PreparedPresentationChange: ($) => {
      const { runtime } = $.model
      return $.run(
        RunControllerEffects.make({
          effects: [() => runtime.restoration.prepare()],
        }),
      )
    },
    CompletedPresentationChange: ($) => {
      const { runtime } = $.model
      return $.evolve({ layoutRevision: (revision) => revision + 1 }).run(
        RunControllerEffects.make({ effects: [() => runtime.restoration.complete()] }),
      )
    },
    // Let an explicit heading/comment navigation replace the captured reading position.
    CancelledPendingRestoration: ($) => {
      const { runtime } = $.model
      return $.run(RunControllerEffects.make({ effects: [() => runtime.restoration.cancelFromHandle()] }))
    },
    CreatedEditor: ($, { editor }) => {
      const w = begin($.model, $.props)
      patch(w, { editor, doc: editor.state.doc })
      reconcileContent(w)
      return finish($, w)
    },
    // Doc-changing transactions: position-based derivations track the live document, not the construction-time snapshot.
    UpdatedDoc: ($, { doc }) => $.evolve({ doc }),
    ChangedContent: ($) => {
      const w = begin($.model, $.props)
      reconcileContent(w)
      return finish($, w)
    },
    // Entry preserves the current interaction; return restores the sidebar's persisted choice.
    ChangedPresentation: ($, { presentation }) =>
      $.evolve({
        panel: (panel) => withPanelPresentation(panel, presentation, $.props.ports.outlinePreference),
      }),
    // Editor selection handler. A focused composer suppresses selection changes, and a mismatch surfaces the anchoring toast.
    ReceivedSelection: ($, { result, editor, source }) => {
      if ($.model.reviewTarget.phase === 'composing') {
        return $.model
      }
      const next = transitionReviewTarget($.model.reviewTarget, { type: 'accept-selection', result, source })
      const effects: ControllerEffect[] = []
      if (result.status === 'mismatch') {
        effects.push(() =>
          toast.error('That selection could not be anchored precisely — try selecting again.', {
            duration: 4000,
            closeButton: true,
          }),
        )
      }
      if (next.decoration.kind !== 'keep') {
        const decoration = next.decoration
        effects.push(() =>
          setPendingHighlight(
            editor.view,
            decoration.kind === 'range' ? { from: decoration.from, to: decoration.to } : null,
          ),
        )
      }
      const step = $.evolve({ reviewTarget: next.state })
      return effects.length > 0 ? step.run(RunControllerEffects.make({ effects })) : step
    },
    MeasuredViewerContainer: ($, { measure }) =>
      $.evolve({
        panel: (panel) =>
          reducePanelVisibility(panel, {
            type: 'measure',
            width: measure.width,
            activeInteraction: measure.activeInteraction,
          }),
      }),
    PressedHotkey: ($, { name, shift }) => {
      const w = begin($.model, $.props)
      pressHotkey(w, name, shift)
      return finish($, w)
    },
    ClearedSelectedThread: ($) => {
      const w = begin($.model, $.props)
      setSelectedRootId(w, null)
      dispatchActive(w, [])
      return finish($, w)
    },
    FocusedBlockUnderPointer: ($, { blockId }) => {
      const w = begin($.model, $.props)
      const block = w.d.visibleBlocks.find((candidate) => candidate.id === blockId)
      if (!block) {
        return $.model
      }
      setFocusedBlockId(w, block.id)
      setKeyboardFocus(w, block.pos)
      return finish($, w)
    },
    EscapedPendingRange: ($) => {
      const w = begin($.model, $.props)
      clearRange(w)
      return finish($, w)
    },
    EscapedBlockFocus: ($) => {
      const w = begin($.model, $.props)
      setFocusedBlockId(w, null)
      setKeyboardFocus(w, null)
      return finish($, w)
    },
    BumpedLayoutRevision: ($) => $.evolve({ layoutRevision: (revision) => revision + 1 }),
    BumpedPresentationRevision: ($) => $.evolve({ presentationChangeRevision: (revision) => revision + 1 }),
    RestoredBlockFocus: ($, { blockId }) => $.evolve({ focusedBlockId: blockId }),
    PrunedFoldedHeadings: ($, { ids }) => $.evolve({ localFoldedHeadingIds: new Set(ids) }),
    CompletedSearchQuery: ($, { index, total }) => $.evolve({ searchIndex: index, searchTotal: total }),
    CompletedMoveSearch: ($, { index, matchFrom }) => {
      const w = begin($.model, $.props)
      const { editor, runtime } = w.model
      patch(w, { searchIndex: index })
      if (matchFrom !== null) {
        unfoldHeadings(w, getFoldedHeadingIdsContainingPosition(matchFrom, w.d.sectionRanges, w.d.foldedHeadingIds))
        effect(w, () => {
          requestAnimationFrame(() => {
            if (editor?.view) {
              elementAtPos(editor.view, matchFrom)?.scrollIntoView({ behavior: 'auto', block: 'nearest' })
            }
            runtime.searchInput.current?.focus()
          })
        })
      }
      return finish($, w)
    },
    CompletedScrollPage: ($, { blockId }) => {
      const w = begin($.model, $.props)
      const block = w.d.visibleBlocks.find((candidate) => candidate.id === blockId)
      if (block) {
        focusBlock(w, block, 'none')
      }
      return finish($, w)
    },
    // The hook's `submitReply` also closed the reply composer once the verdict reply was confirmed.
    SucceededPersistReply: ($) => $.evolve({ replyComposerRootId: null }),
  },
  subscriptions: ({ model, props }) => {
    const { runtime } = model
    const { ports, hotkeys } = props
    return [
      Subscription.make('ArtifactController.lifecycle', lifecycleStream(runtime, ports)),
      Subscription.make('ArtifactController.selection', selectionStream(runtime)),
      Subscription.make('ArtifactController.editor', editorStream(runtime, ports.document)),
      Subscription.make('ArtifactController.content', [ports.document.content], ([content]) =>
        Stream.make(Msg.ChangedContent({ content })),
      ),
      Subscription.make('ArtifactController.presentation', [ports.presentation ?? 'none'], ([presentation]) =>
        Stream.make(Msg.ChangedPresentation({ presentation: presentation === 'none' ? undefined : presentation })),
      ),
      // Registered in this order, so the thread-selection Escape runs before the block-focus Escape.
      Subscription.make('ArtifactController.threadSelection', threadSelectionStream(runtime)),
      Subscription.make('ArtifactController.pointer', pointerStream(runtime)),
      Subscription.make('ArtifactController.escape', escapeStream(runtime)),
      ...hotkeyRegistrations(model, props)
        .filter((registration) => registration.enabled)
        .map((registration) =>
          Subscription.make(`ArtifactController.hotkey.${registration.name}`, [registration.scopes.join(',')], () =>
            hotkeys(registration.keys, {
              scopes: registration.scopes,
              preventDefault: true,
              enableOnFormTags: registration.formTags,
              ignoreEventWhen: registration.ignoreEventWhen,
            }).pipe(Stream.map((press) => Msg.PressedHotkey({ name: registration.name, shift: press.shift }))),
          ),
        ),
    ]
  },
  parts: (p, model) => {
    const d = derive(model, p.props)
    const { runtime } = model
    const { ports } = d
    // The hook assigned `restorationLatestRef` while rendering.
    runtime.restorationLatest = {
      editor: d.editor,
      visibleBlocks: d.visibleBlocks,
      anchorBlocks: d.anchorBlocks,
      focusedBlockId: model.focusedBlockId,
      artifactId: ports.identity.artifactId,
      ports,
    }
    const job: SyncJob = {
      runtime,
      editor: d.editor,
      sectionRanges: d.sectionRanges,
      foldedHeadingIds: d.foldedHeadingIds,
      requestedFoldedHeadingIds: d.requestedFoldedHeadingIds,
      foldPort: ports.folds,
      projection: d.projection,
      activeRootIds: d.activeRootIds,
      listenerLatest: {
        editor: d.editor,
        visibleBlocks: d.visibleBlocks,
        navigationEnabled: ports.keyboard.navigationEnabled,
        hasPendingRange: d.hasPendingRange,
        hostEscapeReady: d.hostEscapeReady,
        effectiveSelectedRootId: d.effectiveSelectedRootId,
        focusedBlockId: model.focusedBlockId,
        setLastNavWasHotkey: ports.focus.setLastNavWasHotkey,
      },
    }
    return {
      presentationChangeRevision: model.presentationChangeRevision,
      layoutRevision: model.layoutRevision,
      // The same three requests as `PreparedPresentationChange`, `CompletedPresentationChange` and `CancelledPendingRestoration`, for a host outside the closure (the completion does not bump `layoutRevision`).
      presentationHandle: runtime.memos.presentationHandle(runtime.restoration),
      editor: d.editor,
      search: {
        isOpen: model.searchOpen,
        query: model.searchQuery,
        currentIndex: model.searchIndex,
        totalMatches: model.searchTotal,
      },

      outlineItems: d.outlineItems,
      outlineOpen: d.outlineOpen,

      blocks: d.visibleBlocks,
      showFocusHotkeys: d.hasFocusedBlock && (ports.focus.lastNavWasHotkey || model.focusHotkeysCollapsed),
      focusHotkeysCollapsed: model.focusHotkeysCollapsed,

      threads: d.threads,
      resolvedThreads: d.resolvedThreads,
      highlights: d.highlights,

      selectionToolbar: d.selectionToolbar,
      pendingRange: d.pendingRange,
      commentRailOpen: d.commentRailOpen,

      composer: d.composer,
      submitComment: (submission: BlockCommentSubmission) => submitArtifactComment(ports, submission),

      replyComposerRootId: d.effectiveReplyComposerRootId,
      submitReply: (rootCommentId: string, contentText: string) =>
        submitArtifactReply(ports, rootCommentId, contentText),

      deepLinkReady: d.projection != null,
      targetActive: d.targetActive,
      hostEscapeReady: d.hostEscapeReady,
      currentUserDisplayName: d.author?.displayName,
      currentUserAvatarUrl: d.author?.avatarUrl,

      // The viewer container: focusable, reports its width. `focusViewer` is the focus Command `closeSearch` runs.
      viewerContainer: p.part('div', (b) =>
        b.ref(ViewerRef).onMount(
          ObserveViewerContainer({
            activeInteraction: d.railInteractionActive,
            outlinePreference: model.panel.outlinePreference,
            trace: ports.trace,
            traceInstanceId: ports.traceInstanceId,
          }).pipe(Mount.map((measure) => Msg.MeasuredViewerContainer({ measure }))),
        ),
      ),
      documentScroll: p.part(['div', 'section', 'main', 'article'], (b) =>
        b.onMount(
          ObserveArtifactDocument({ runtime, editor: d.editor, outlineItems: d.outlineItems, doc: d.doc }).pipe(
            Mount.map((event) => {
              if (event.type === 'focus') {
                return Msg.RestoredBlockFocus({ blockId: event.blockId })
              }
              return event.type === 'layout' ? Msg.BumpedLayoutRevision() : Msg.BumpedPresentationRevision()
            }),
          ),
        ),
      ),
      rail: p.part(['aside', 'div', 'section'], (b) => b.onMount(HoldArtifactElement({ holder: runtime.rail }))),
      sync: p.part(['span', 'div'], (b) =>
        // The job is new each time and reaches the DOM (the runtime holds elements): the mount's args equality must not hash it.
        b.onMount(
          SyncArtifactController({ job: Equal.byReferenceUnsafe(job) }).pipe(
            Mount.map(({ ids }) => Msg.PrunedFoldedHeadings({ ids })),
          ),
        ),
      ),
      searchInput: p.part('input', (b) =>
        b
          .value(model.searchQuery)
          .on('input', ({ value }) => Msg.UpdatedSearchQuery({ query: value }))
          .onMount(HoldArtifactElement({ holder: runtime.searchInput })),
      ),
      searchPrevious: p.part('button', (b) => b.on('click', Msg.RequestedPreviousSearchMatch())),
      searchNext: p.part('button', (b) => b.on('click', Msg.RequestedNextSearchMatch())),
      searchClose: p.part('button', (b) => b.on('click', Msg.RequestedCloseSearch())),
      trigger: p.part('button', (b, request: ArtifactControllerRequest) => b.on('click', request)),
    }
  },
})

// ---------------------------------------------------------------------------------------------------------------------
// Sending a request from a component that only holds the owner
// ---------------------------------------------------------------------------------------------------------------------

const ArtifactControllerSendMessage = UiSchema.TaggedEnum({ MountedSend: {} })

export const ArtifactControllerSendEvents = UiSchema.TaggedEnum({ Sent: {} })

// Render it while a request is pending: it sends `request` to the nearest ArtifactController above it once, when it mounts,
// then emits `Sent` so the parent stops rendering it. Key it per request.
export const ArtifactControllerSend = Html.component({
  name: 'UiArtifactControllerSend',
  props: Schema.Struct({ request: opaque<ArtifactControllerRequest>() }),
  model: Schema.Null,
  message: ArtifactControllerSendMessage,
  events: ArtifactControllerSendEvents,
}).make({
  init: () => null,
  update: {
    MountedSend: ($) => $.send(ArtifactController, $.props.request).emit(ArtifactControllerSendEvents.Sent()),
  },
  subscriptions: () => [
    Subscription.make('ArtifactControllerSend.once', Stream.make(ArtifactControllerSendMessage.MountedSend())),
  ],
  view: (h) => h.text(''),
})
