import { Mount, UiSchema } from '@effect/ui'
import { Html, HtmlCommand } from '@effect/ui/html'
import type { Editor } from '@tiptap/react'
import { Effect, Option, Queue, Schema, Stream } from 'effect'

import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount, AvatarImage, AvatarRoot } from '../../components/avatar.ui'
import { opaque } from '../../effect-ui/opaque'
import { measureRangeExtent } from './range-extent'
import { mountedEditorView } from '../../lib/mounted-editor-view'

export interface CommentGutterParticipantV2 {
  name: string
  avatarUrl: string
}

/** One gutter row: all root threads anchored to the same resolved block. */
export interface CommentGutterItemV2 {
  /** Absolute ProseMirror position of the commented block node. */
  blockPos: number
  /** Root comment IDs on this block, in rail display order. */
  rootCommentIds: string[]
  /** Unique thread participants across the block's threads. */
  participants: CommentGutterParticipantV2[]
  /**
   * For precise-range items, the union document range of the block's threads.
   * When present the avatar centers on the range's vertical midpoint (aligned
   * with its rail); absent for whole-block items, which center on the block.
   */
  anchorFrom?: number
  anchorTo?: number
}

/** Hover/click payload, the V1-compatible contract (ids + rect). */
export interface CommentGutterItemInfoV2 {
  blockPos: number
  rootCommentIds: string[]
  rect: DOMRect
}

type PositionedGutterItem = CommentGutterItemV2 & { top: number }

const RectSchema = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
  top: Schema.Number,
  right: Schema.Number,
  bottom: Schema.Number,
  left: Schema.Number,
})

export const CommentGutterOverlayV2Props = Schema.Struct({
  editor: opaque<Editor | null>(),
  items: opaque<CommentGutterItemV2[]>(),
})

export const CommentGutterOverlayV2Model = Schema.Struct({
  positioned: opaque<PositionedGutterItem[]>(),
  hoveredKey: Schema.NullOr(Schema.String),
})

export const CommentGutterOverlayV2Message = UiSchema.TaggedEnum({
  ChangedLayout: { positioned: opaque<PositionedGutterItem[]>() },
  EnteredItem: { key: Schema.String },
  LeftItem: {},
  PressedItem: { key: Schema.String },
  CompletedMeasureHover: { key: Schema.String, rect: opaque<Option.Option<Html.Rect>>() },
  CompletedMeasureClick: { key: Schema.String, rect: opaque<Option.Option<Html.Rect>>() },
})

// `UnhoveredItem` is the V1 contract's `onItemHover(null)`.
export const CommentGutterOverlayV2Events = UiSchema.TaggedEnum({
  HoveredItem: {
    blockPos: Schema.Number,
    rootCommentIds: Schema.Array(Schema.String),
    rect: RectSchema,
  },
  UnhoveredItem: {},
  ClickedItem: {
    blockPos: Schema.Number,
    rootCommentIds: Schema.Array(Schema.String),
    rect: RectSchema,
  },
})

const GutterItem = Html.ref('CommentGutterOverlayV2.item', 'div')

const itemKey = (item: CommentGutterItemV2) => item.rootCommentIds.join(',')

function getInitials(name: string): string {
  return name
    .split(' ')
    .map((word) => word[0])
    .join('')
    .toUpperCase()
    .slice(0, 2)
}

// Re-measures after two frames, on each editor transaction and on each resize of the overlay: React node views (code blocks) mount asynchronously. Returns the function that stops all of it.
export const observeOverlayLayout = (node: Element, editor: Editor | null, measure: () => void): (() => void) => {
  let raf = 0
  const bump = () => {
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(measure)
  }
  const deferred = requestAnimationFrame(() => requestAnimationFrame(bump))
  editor?.on('transaction', bump)
  const observer = new ResizeObserver(bump)
  observer.observe(node)
  return () => {
    cancelAnimationFrame(raf)
    cancelAnimationFrame(deferred)
    editor?.off('transaction', bump)
    observer.disconnect()
  }
}

const measureGutter = (node: Element, editor: Editor | null, items: readonly CommentGutterItemV2[]) => {
  const view = mountedEditorView(editor)
  if (!view) {
    return []
  }
  const overlayTop = node.getBoundingClientRect().top
  const result: PositionedGutterItem[] = []
  for (const item of items) {
    try {
      // A precise-range item centers on its range's vertical midpoint (so the avatar lines up with its rail); a whole-block item centers on the block.
      if (item.anchorFrom != null && item.anchorTo != null) {
        const extent = measureRangeExtent(view, item.anchorFrom, item.anchorTo)
        if (extent) {
          result.push({ ...item, top: (extent.top + extent.bottom) / 2 - overlayTop })
          continue
        }
      }
      const dom = view.nodeDOM(item.blockPos)
      if (!(dom instanceof HTMLElement)) {
        continue
      }
      const rect = dom.getBoundingClientRect()
      result.push({ ...item, top: rect.top - overlayTop + rect.height / 2 })
    } catch {
      // Position may be stale while the document changes.
    }
  }
  return result
}

// Put on the overlay: reports the items' tops on mount, on each layout change and when the editor or items change. The editor's listener is the one the first render saw, as in React.
export const MeasureGutter = Mount.makeStream(
  'MeasureGutter',
  { args: { editor: opaque<Editor | null>(), items: opaque<CommentGutterItemV2[]>() } },
  (node: HTMLElement, args, changes) =>
    Stream.callback<PositionedGutterItem[]>(
      Effect.fnUntraced(function* (queue) {
        let latest = args
        const measure = () => Queue.offerUnsafe(queue, measureGutter(node, latest.editor, latest.items))
        const stop = observeOverlayLayout(node, args.editor, measure)
        yield* Effect.addFinalizer(() => Effect.sync(stop))
        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => {
            latest = next
            measure()
          }),
        ).pipe(Effect.forkScoped)
      }),
    ),
)

export const CommentGutterOverlayV2 = Html.component({
  name: 'CommentGutterOverlayV2',
  props: CommentGutterOverlayV2Props,
  model: CommentGutterOverlayV2Model,
  message: CommentGutterOverlayV2Message,
  events: CommentGutterOverlayV2Events,
}).make({
  init: () => ({ positioned: [], hoveredKey: null }),
  update: {
    ChangedLayout: ($, { positioned }) => $.evolve({ positioned }),
    // The rect arrives a tick later: a leave in between clears `hoveredKey`, so the late rect is dropped.
    EnteredItem: ($, { key }) =>
      $.evolve({ hoveredKey: key }).run(
        HtmlCommand.measure(GutterItem.at(key), (rect) =>
          CommentGutterOverlayV2Message.CompletedMeasureHover({ key, rect }),
        ),
      ),
    LeftItem: ($) => $.evolve({ hoveredKey: null }).emit(CommentGutterOverlayV2Events.UnhoveredItem()),
    PressedItem: ($, { key }) =>
      $.run(
        HtmlCommand.measure(GutterItem.at(key), (rect) =>
          CommentGutterOverlayV2Message.CompletedMeasureClick({ key, rect }),
        ),
      ),
    CompletedMeasureHover: ($, { key, rect }) => {
      const item = $.model.positioned.find((candidate) => itemKey(candidate) === key)
      if ($.model.hoveredKey !== key || item === undefined || Option.isNone(rect)) {
        return $.model
      }
      return $.emit(
        CommentGutterOverlayV2Events.HoveredItem({
          blockPos: item.blockPos,
          rootCommentIds: item.rootCommentIds,
          rect: rect.value,
        }),
      )
    },
    CompletedMeasureClick: ($, { key, rect }) => {
      const item = $.model.positioned.find((candidate) => itemKey(candidate) === key)
      if (item === undefined || Option.isNone(rect)) {
        return $.model
      }
      return $.emit(
        CommentGutterOverlayV2Events.ClickedItem({
          blockPos: item.blockPos,
          rootCommentIds: item.rootCommentIds,
          rect: rect.value,
        }),
      )
    },
  },
  view: (h, model) => {
    const { positioned } = model
    return h.div
      .class('artifact-viewer-v2-comment-gutter')
      .attr('aria-hidden', String(positioned.length === 0))
      .onMount(
        MeasureGutter({ editor: h.props.editor, items: h.props.items }).pipe(
          Mount.map((next) => CommentGutterOverlayV2Message.ChangedLayout({ positioned: next })),
        ),
      )
      .children(
        positioned.map((item) => {
          const key = itemKey(item)
          return h.div
            .key(key)
            .ref(GutterItem.at(key))
            .class('artifact-viewer-v2-comment-gutter-item')
            .style({ top: `${item.top}px` })
            .on('mouseenter', CommentGutterOverlayV2Message.EnteredItem({ key }))
            .on('mouseleave', CommentGutterOverlayV2Message.LeftItem())
            .on('click', CommentGutterOverlayV2Message.PressedItem({ key }))
            .children(
              AvatarGroup(h, { class: '*:data-[slot=avatar]:ring-0' }).children(
                item.participants.slice(0, 3).map((participant) =>
                  Avatar(h, {
                    key: `${key}:${participant.name}`,
                    props: { src: participant.avatarUrl },
                    view: (avatar) =>
                      AvatarRoot(h, avatar, { class: 'size-5' }).children(
                        AvatarImage(h, avatar, { alt: participant.name }),
                        AvatarFallback(h, avatar, { class: 'text-[9px]' })?.children(getInitials(participant.name)),
                      ),
                  }),
                ),
                item.participants.length > 3
                  ? AvatarGroupCount(h, { class: 'size-5 text-[9px]' }).children(`+${item.participants.length - 3}`)
                  : null,
              ),
            )
        }),
      )
  },
})
