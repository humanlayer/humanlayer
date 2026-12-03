import { Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Editor } from '@tiptap/react'
import { Effect, Queue, Schema, Stream } from 'effect'

import { opaque } from '../../effect-ui/opaque'
import { zustandStream } from '../../effect-ui/store'
import { isArtifactCommentRootActive, useArtifactCommentFocusStore } from '../controller/transient-focus-store'
import { observeOverlayLayout } from './CommentGutterOverlayV2.ui'
import { measureRangeExtent } from './range-extent'
import { mountedEditorView } from '../../lib/mounted-editor-view'

/** One resolved inline comment range that needs a drawn right-edge rail. */
export interface CommentRangeRailV2 {
  /** Stable key, typically the root comment ID. */
  key: string
  /** Resolved inline range document positions. */
  from: number
  to: number
  /** Brighten while any of the range's threads is selected/hovered. */
  active: boolean
}

interface RailSegment {
  key: string
  active: boolean
  top: number
  height: number
}

interface RailLayout {
  left: number
  segments: RailSegment[]
}

/** Matches the whole-block rail's `inset -2px` box-shadow width. */
const RAIL_WIDTH = 2

export const CommentRangeRailOverlayV2Props = Schema.Struct({
  editor: opaque<Editor | null>(),
  ranges: opaque<CommentRangeRailV2[]>(),
})

export const CommentRangeRailOverlayV2Model = Schema.Struct({
  layout: opaque<RailLayout>(),
  selectedRootId: Schema.NullOr(Schema.String),
  hoveredRootId: Schema.NullOr(Schema.String),
})

export const CommentRangeRailOverlayV2Message = UiSchema.TaggedEnum({
  ChangedLayout: { layout: opaque<RailLayout>() },
  ChangedSelectedRoot: { rootId: Schema.NullOr(Schema.String) },
  ChangedHoveredRoot: { rootId: Schema.NullOr(Schema.String) },
})

const measureRails = (node: Element, editor: Editor | null, ranges: readonly CommentRangeRailV2[]): RailLayout => {
  const view = mountedEditorView(editor)
  if (!view) {
    return { left: 0, segments: [] }
  }
  const overlayRect = node.getBoundingClientRect()
  // The content column's right edge — where every block's rail sits — is the editor root's border-box right, less its right padding/border.
  const rootEl = view.dom as HTMLElement
  const rootRect = rootEl.getBoundingClientRect()
  const rootStyle = getComputedStyle(rootEl)
  const columnRight =
    rootRect.right - parseFloat(rootStyle.paddingRight || '0') - parseFloat(rootStyle.borderRightWidth || '0')
  const left = columnRight - overlayRect.left - RAIL_WIDTH
  const segments: RailSegment[] = []
  for (const range of ranges) {
    const extent = measureRangeExtent(view, range.from, range.to)
    if (!extent) {
      continue
    }
    segments.push({
      key: range.key,
      active: range.active,
      top: extent.top - overlayRect.top,
      height: extent.bottom - extent.top,
    })
  }
  return { left, segments }
}

// Put on the overlay: reports the rails on mount, on each layout change and when the editor or ranges change. With no editor it measures nothing; when the editor arrives it starts listening to it, as React's mounted inner component did.
export const MeasureRails = Mount.makeStream(
  'MeasureRails',
  { args: { editor: opaque<Editor | null>(), ranges: opaque<CommentRangeRailV2[]>() } },
  (node: HTMLElement, args, changes) =>
    Stream.callback<RailLayout>(
      Effect.fnUntraced(function* (queue) {
        let latest = args
        let observed: Editor | null = null
        let stop: (() => void) | undefined
        const measure = () => Queue.offerUnsafe(queue, measureRails(node, latest.editor, latest.ranges))
        yield* Effect.addFinalizer(() => Effect.sync(() => stop?.()))
        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => {
            latest = next
            if (next.editor !== observed) {
              stop?.()
              stop = next.editor === null ? undefined : observeOverlayLayout(node, next.editor, measure)
              observed = next.editor
            }
            measure()
          }),
        ).pipe(Effect.forkScoped)
      }),
    ),
)

/**
 * Right-edge rail for precise inline comment ranges: one contiguous bar spanning each range's full vertical extent, pinned to the document column's right edge beside the gutter avatar.
 */
export const CommentRangeRailOverlayV2 = Html.component({
  name: 'CommentRangeRailOverlayV2',
  props: CommentRangeRailOverlayV2Props,
  model: CommentRangeRailOverlayV2Model,
  message: CommentRangeRailOverlayV2Message,
}).make({
  init: () => {
    const { selectedRootId, hoveredRootId } = useArtifactCommentFocusStore.getState()
    return { layout: { left: 0, segments: [] }, selectedRootId, hoveredRootId }
  },
  update: {
    ChangedLayout: ($, { layout }) => $.evolve({ layout }),
    ChangedSelectedRoot: ($, { rootId }) => $.evolve({ selectedRootId: rootId }),
    ChangedHoveredRoot: ($, { rootId }) => $.evolve({ hoveredRootId: rootId }),
  },
  subscriptions: ({ props }) =>
    props.editor === null
      ? []
      : [
          Subscription.make(
            'selected-root',
            zustandStream(useArtifactCommentFocusStore, (state) => state.selectedRootId).pipe(
              Stream.map((rootId) => CommentRangeRailOverlayV2Message.ChangedSelectedRoot({ rootId })),
            ),
          ),
          Subscription.make(
            'hovered-root',
            zustandStream(useArtifactCommentFocusStore, (state) => state.hoveredRootId).pipe(
              Stream.map((rootId) => CommentRangeRailOverlayV2Message.ChangedHoveredRoot({ rootId })),
            ),
          ),
        ],
  view: (h, model) => {
    const { selectedRootId, hoveredRootId } = model
    const { left, segments } = model.layout
    return h.div
      .class('artifact-viewer-v2-comment-rail-overlay')
      .attr('aria-hidden', 'true')
      .onMount(
        MeasureRails({ editor: h.props.editor, ranges: h.props.ranges }).pipe(
          Mount.map((layout) => CommentRangeRailOverlayV2Message.ChangedLayout({ layout })),
        ),
      )
      .children(
        h.props.editor === null
          ? []
          : segments.map((segment) => {
              const active =
                segment.active || isArtifactCommentRootActive({ selectedRootId, hoveredRootId }, segment.key)
              return h.div
                .key(segment.key)
                .class(
                  active
                    ? 'artifact-viewer-v2-comment-rail artifact-viewer-v2-comment-rail-active'
                    : 'artifact-viewer-v2-comment-rail',
                )
                .style({ left: `${left}px`, top: `${segment.top}px`, height: `${segment.height}px` })
            }),
      )
  },
})
