import { Mount, UiSchema } from '@effect/ui'
import { Html, HtmlCommand } from '@effect/ui/html'
import type { Editor } from '@tiptap/react'
import { Effect, Option, Queue, Schema, Stream } from 'effect'

import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount, AvatarImage, AvatarRoot } from '../components/avatar.ui'
import { opaque } from '../effect-ui/opaque'
import type { BlockComment, CommentedBlock } from './CommentGutter'
import { getCommentedBlocks } from './CommentGutter'
import { mountedEditorView } from '../lib/mounted-editor-view'

export interface GutterItemInfo {
  comments: BlockComment[]
  lineNumber: number
  rect: DOMRect
}

interface PositionedBlock {
  key: string
  top: number
  comments: CommentedBlock['comments']
}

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

export const CommentGutterOverlayProps = Schema.Struct({
  editor: opaque<Editor | null>(),
})

export const CommentGutterOverlayModel = Schema.Struct({
  positioned: opaque<PositionedBlock[]>(),
})

export const CommentGutterOverlayMessage = UiSchema.TaggedEnum({
  ChangedLayout: { positioned: opaque<PositionedBlock[]>() },
  EnteredItem: { key: Schema.String },
  LeftItem: {},
  PressedItem: { key: Schema.String },
  CompletedMeasureHover: { key: Schema.String, rect: opaque<Option.Option<Html.Rect>>() },
  CompletedMeasureClick: { key: Schema.String, rect: opaque<Option.Option<Html.Rect>>() },
})

// `UnhoveredItem` is the React `onGutterItemHover(null)`.
export const CommentGutterOverlayEvents = UiSchema.TaggedEnum({
  HoveredItem: { comments: opaque<BlockComment[]>(), lineNumber: Schema.Number, rect: RectSchema },
  UnhoveredItem: {},
  ClickedItem: { comments: opaque<BlockComment[]>(), lineNumber: Schema.Number, rect: RectSchema },
})

const GutterItem = Html.ref('CommentGutterOverlay.item', 'div')

function getInitials(name: string): string {
  return name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 2)
}

function getUniqueParticipants(comments: BlockComment[]): Array<{ name: string; avatarUrl: string }> {
  const allParticipants = comments.flatMap((c) => c.participants)
  if (allParticipants.length === 0) {
    // Fallback: use root comment authors when no participants data
    return comments.map((c) => ({ name: c.authorName, avatarUrl: c.authorAvatarUrl }))
  }
  const seen = new Set<string>()
  return allParticipants.filter((p) => {
    if (seen.has(p.name)) {
      return false
    }
    seen.add(p.name)
    return true
  })
}

const measureBlocks = (editor: Editor): PositionedBlock[] => {
  const blocks = getCommentedBlocks(editor.state)
  if (blocks.length === 0 || mountedEditorView(editor) === null) {
    return []
  }
  const editorRect = editor.view.dom.getBoundingClientRect()
  const next: PositionedBlock[] = []
  for (const block of blocks) {
    try {
      // The node's own rect, not coordsAtPos: NodeViews without a contentDOM (mermaid code blocks) return wrong coords inside the node.
      let top: number
      const dom = editor.view.nodeDOM(block.blockPos)
      if (dom instanceof HTMLElement) {
        top = dom.getBoundingClientRect().top - editorRect.top
      } else {
        top = editor.view.coordsAtPos(block.blockPos + 1).top - editorRect.top
      }
      const key = block.comments.map((c) => c.commentId).join(',')
      next.push({ key, top, comments: block.comments })
    } catch {
      // Position might be invalid if doc changed
    }
  }
  return next
}

// Put on the overlay: reports the blocks' tops on mount, after two frames (React node views mount in a microtask), on each editor transaction and on each resize of `.tiptap-comment-wrapper`. A new editor restarts all of it.
export const MeasureGutter = Mount.makeStream(
  'MeasureGutter',
  { args: { editor: opaque<Editor | null>() } },
  (_node: HTMLElement, args, changes) =>
    Stream.callback<PositionedBlock[]>(
      Effect.fnUntraced(function* (queue) {
        let stop: (() => void) | undefined
        const start = (editor: Editor | null) => {
          stop?.()
          stop = undefined
          if (editor === null || mountedEditorView(editor) === null) {
            Queue.offerUnsafe(queue, [])
            return
          }
          let raf = 0
          const measure = () => Queue.offerUnsafe(queue, measureBlocks(editor))
          const onUpdate = () => {
            cancelAnimationFrame(raf)
            raf = requestAnimationFrame(measure)
          }
          measure()
          const deferred = requestAnimationFrame(() => {
            requestAnimationFrame(measure)
          })
          editor.on('transaction', onUpdate)
          const wrapper = editor.view.dom.closest('.tiptap-comment-wrapper')
          const observer = wrapper ? new ResizeObserver(onUpdate) : undefined
          if (wrapper) {
            observer?.observe(wrapper)
          }
          stop = () => {
            editor.off('transaction', onUpdate)
            cancelAnimationFrame(raf)
            cancelAnimationFrame(deferred)
            observer?.disconnect()
          }
        }
        let current = args.editor
        start(current)
        yield* Effect.addFinalizer(() => Effect.sync(() => stop?.()))
        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => {
            if (next.editor !== current) {
              current = next.editor
              start(current)
            }
          }),
        ).pipe(Effect.forkScoped)
      }),
    ),
)

const lineNumberOf = (comments: BlockComment[]) => comments[0]?.lineNumber ?? 0

export const CommentGutterOverlay = Html.component({
  name: 'CommentGutterOverlay',
  props: CommentGutterOverlayProps,
  model: CommentGutterOverlayModel,
  message: CommentGutterOverlayMessage,
  events: CommentGutterOverlayEvents,
}).make({
  init: () => ({ positioned: [] }),
  update: {
    ChangedLayout: ($, { positioned }) => $.evolve({ positioned }),
    EnteredItem: ($, { key }) =>
      $.run(
        HtmlCommand.measure(GutterItem.at(key), (rect) =>
          CommentGutterOverlayMessage.CompletedMeasureHover({ key, rect }),
        ),
      ),
    LeftItem: ($) => $.emit(CommentGutterOverlayEvents.UnhoveredItem()),
    PressedItem: ($, { key }) =>
      $.run(
        HtmlCommand.measure(GutterItem.at(key), (rect) =>
          CommentGutterOverlayMessage.CompletedMeasureClick({ key, rect }),
        ),
      ),
    CompletedMeasureHover: ($, { key, rect }) => {
      const item = $.model.positioned.find((candidate) => candidate.key === key)
      if (item === undefined || Option.isNone(rect)) {
        return $.model
      }
      return $.emit(
        CommentGutterOverlayEvents.HoveredItem({
          comments: item.comments,
          lineNumber: lineNumberOf(item.comments),
          rect: rect.value,
        }),
      )
    },
    CompletedMeasureClick: ($, { key, rect }) => {
      const item = $.model.positioned.find((candidate) => candidate.key === key)
      if (item === undefined || Option.isNone(rect)) {
        return $.model
      }
      return $.emit(
        CommentGutterOverlayEvents.ClickedItem({
          comments: item.comments,
          lineNumber: lineNumberOf(item.comments),
          rect: rect.value,
        }),
      )
    },
  },
  view: (h, model) => {
    const { positioned } = model
    // React drew nothing while no block had comments; the mount needs a node, so the overlay stays as an empty absolute box.
    return h.div
      .class('comment-gutter-overlay')
      .onMount(
        MeasureGutter({ editor: h.props.editor }).pipe(
          Mount.map((next) => CommentGutterOverlayMessage.ChangedLayout({ positioned: next })),
        ),
      )
      .children(
        positioned.map((block) => {
          const participants = getUniqueParticipants(block.comments)
          return h.div
            .key(block.key)
            .ref(GutterItem.at(block.key))
            .class('comment-gutter-item cursor-pointer')
            .style({ top: `${block.top}px` })
            .on('mouseenter', CommentGutterOverlayMessage.EnteredItem({ key: block.key }))
            .on('mouseleave', CommentGutterOverlayMessage.LeftItem())
            .on('click', CommentGutterOverlayMessage.PressedItem({ key: block.key }))
            .children(
              AvatarGroup(h, { class: '*:data-[slot=avatar]:ring-0' }).children(
                participants.slice(0, 3).map((p) =>
                  Avatar(h, {
                    key: `${block.key}:${p.name}`,
                    props: { src: p.avatarUrl },
                    view: (avatar) =>
                      AvatarRoot(h, avatar, { class: 'size-6 border border-border' }).children(
                        AvatarImage(h, avatar, { alt: p.name }),
                        AvatarFallback(h, avatar, { class: 'text-[10px]' })?.children(getInitials(p.name)),
                      ),
                  }),
                ),
                participants.length > 3
                  ? AvatarGroupCount(h, { class: 'size-6 text-[10px]' }).children(`+${participants.length - 3}`)
                  : null,
              ),
            )
        }),
      )
  },
})
