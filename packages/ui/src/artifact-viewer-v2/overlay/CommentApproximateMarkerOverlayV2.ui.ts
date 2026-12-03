import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Editor } from '@tiptap/react'
import { Effect, Queue, Schema, Stream } from 'effect'
import { MessageSquareDashed } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { opaque } from '../../effect-ui/opaque'
import { observeOverlayLayout } from './CommentGutterOverlayV2.ui'
import { mountedEditorView } from '../../lib/mounted-editor-view'

/** One best-effort marker: Outdated threads whose saved neighbors place them at a block edge. */
export interface CommentApproximateMarkerV2 {
  key: string
  /** Absolute ProseMirror position of the surviving neighbor block. */
  blockPos: number
  edge: 'after' | 'before'
  rootCommentIds: string[]
}

/** Root IDs on a marker element, space-separated for `~=` attribute lookups. */
export const APPROXIMATE_MARKER_ROOT_IDS_ATTRIBUTE = 'data-approximate-root-ids'

type PositionedMarker = CommentApproximateMarkerV2 & { top: number; left: number; width: number }

export const CommentApproximateMarkerOverlayV2Props = Schema.Struct({
  editor: opaque<Editor | null>(),
  markers: opaque<CommentApproximateMarkerV2[]>(),
})

export const CommentApproximateMarkerOverlayV2Model = Schema.Struct({
  positioned: opaque<PositionedMarker[]>(),
})

export const CommentApproximateMarkerOverlayV2Message = UiSchema.TaggedEnum({
  ChangedLayout: { positioned: opaque<PositionedMarker[]>() },
  ClickedMarker: { rootCommentIds: Schema.Array(Schema.String) },
})

export const CommentApproximateMarkerOverlayV2Events = UiSchema.TaggedEnum({
  ClickedMarker: { rootCommentIds: Schema.Array(Schema.String) },
})

const measureMarkers = (node: Element, editor: Editor | null, markers: readonly CommentApproximateMarkerV2[]) => {
  const view = mountedEditorView(editor)
  if (!view) {
    return []
  }
  const overlayRect = node.getBoundingClientRect()
  const result: PositionedMarker[] = []
  for (const marker of markers) {
    try {
      const dom = view.nodeDOM(marker.blockPos)
      if (!(dom instanceof HTMLElement)) {
        continue
      }
      const rect = dom.getBoundingClientRect()
      result.push({
        ...marker,
        top: (marker.edge === 'after' ? rect.bottom : rect.top) - overlayRect.top,
        left: rect.left - overlayRect.left,
        width: rect.width,
      })
    } catch {
      // Position may be stale while the document changes.
    }
  }
  return result
}

// Put on the overlay: reports the markers' boxes on mount, on each layout change and when the editor or markers change. The editor's listener is the one the first render saw, as in React.
export const MeasureApproximateMarkers = Mount.makeStream(
  'MeasureApproximateMarkers',
  { args: { editor: opaque<Editor | null>(), markers: opaque<CommentApproximateMarkerV2[]>() } },
  (node: HTMLElement, args, changes) =>
    Stream.callback<PositionedMarker[]>(
      Effect.fnUntraced(function* (queue) {
        let latest = args
        const measure = () => Queue.offerUnsafe(queue, measureMarkers(node, latest.editor, latest.markers))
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

export const CommentApproximateMarkerOverlayV2 = Html.component({
  name: 'CommentApproximateMarkerOverlayV2',
  props: CommentApproximateMarkerOverlayV2Props,
  model: CommentApproximateMarkerOverlayV2Model,
  message: CommentApproximateMarkerOverlayV2Message,
  events: CommentApproximateMarkerOverlayV2Events,
}).make({
  init: () => ({ positioned: [] }),
  update: {
    ChangedLayout: ($, { positioned }) => $.evolve({ positioned }),
    ClickedMarker: ($, { rootCommentIds }) =>
      $.emit(CommentApproximateMarkerOverlayV2Events.ClickedMarker({ rootCommentIds })),
  },
  view: (h, model) =>
    h.div
      .class('artifact-viewer-v2-approximate-marker-overlay')
      .onMount(
        MeasureApproximateMarkers({ editor: h.props.editor, markers: h.props.markers }).pipe(
          Mount.map((positioned) => CommentApproximateMarkerOverlayV2Message.ChangedLayout({ positioned })),
        ),
      )
      .children(
        model.positioned.map((marker) => {
          const count = marker.rootCommentIds.length
          const label = count === 1 ? 'Show outdated comment' : `Show ${count} outdated comments`
          return h.div
            .key(marker.key)
            .class('artifact-viewer-v2-approximate-marker')
            .style({ top: `${marker.top}px`, left: `${marker.left}px`, width: `${marker.width}px` })
            .attr(APPROXIMATE_MARKER_ROOT_IDS_ATTRIBUTE, marker.rootCommentIds.join(' '))
            .children(
              h.button
                .attrs({
                  type: 'button',
                  'aria-label': label,
                  title: 'The text this comment was on changed. It was about here.',
                })
                .class('artifact-viewer-v2-approximate-marker-pill')
                .on('click', CommentApproximateMarkerOverlayV2Message.ClickedMarker({ rootCommentIds: marker.rootCommentIds }))
                .children(
                  Icon(h, 'MessageSquareDashed', MessageSquareDashed, { class: 'size-3' }),
                  count > 1 ? h.span.children(String(count)) : null,
                ),
            )
        }),
      ),
})
