import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'

import { cn } from '../../lib/utils'

const PREVIEW_LINES = 3

export const CommentOriginalTextProps = Schema.Struct({
  text: Schema.String,
})

export const CommentOriginalTextModel = Schema.Struct({
  expanded: Schema.Boolean,
  overflowing: Schema.Boolean,
})

export const CommentOriginalTextMessage = UiSchema.TaggedEnum({
  ClickedToggle: {},
  MeasuredQuote: { overflowing: Schema.Boolean },
})

// Measures the clamped quote while it is collapsed, and again on resize: the rail can mount narrow and widen afterwards.
export const MeasureQuote = Mount.makeStream(
  'MeasureQuote',
  { args: { expanded: Schema.Boolean } },
  (node: HTMLQuoteElement, _args, changes) =>
    Stream.callback<boolean>(
      Effect.fnUntraced(function* (queue) {
        const check = () => Queue.offerUnsafe(queue, node.scrollHeight > node.clientHeight + 1)
        let observer: ResizeObserver | null = null
        const stop = () => {
          observer?.disconnect()
          observer = null
        }
        yield* Effect.addFinalizer(() => Effect.sync(stop))
        yield* Stream.runForEach(changes, ({ expanded }) =>
          Effect.sync(() => {
            stop()
            if (expanded) {
              return
            }
            check()
            if (typeof ResizeObserver === 'undefined') {
              return
            }
            observer = new ResizeObserver(check)
            observer.observe(node)
          }),
        ).pipe(Effect.forkScoped)
      }),
    ),
)

export const CommentOriginalText = Html.component({
  name: 'CommentOriginalText',
  props: CommentOriginalTextProps,
  model: CommentOriginalTextModel,
  message: CommentOriginalTextMessage,
}).make({
  init: () => ({ expanded: false, overflowing: false }),
  update: {
    ClickedToggle: ($) => $.evolve({ expanded: (open) => !open }),
    MeasuredQuote: ($, { overflowing }) => $.evolve({ overflowing }),
  },
  view: (h, model) => {
    const { text } = h.props
    const { expanded, overflowing } = model
    const canExpand = expanded || overflowing || text.split('\n').length > PREVIEW_LINES

    return h.div
      .class('artifact-viewer-v2-comment-original-text')
      .children(
        h.span.class('artifact-viewer-v2-comment-original-text-label').children('Original text'),
        h.blockquote
          .class(
            cn(
              'artifact-viewer-v2-comment-original-text-quote',
              expanded && 'artifact-viewer-v2-comment-original-text-quote-expanded',
            ),
          )
          .onMount(
            MeasureQuote({ expanded }).pipe(
              Mount.map((isOverflowing) => CommentOriginalTextMessage.MeasuredQuote({ overflowing: isOverflowing })),
            ),
          )
          .children(text),
        canExpand
          ? h.button
              .attrs({ type: 'button', 'aria-expanded': String(expanded) })
              .class('artifact-viewer-v2-comment-thread-action')
              .on('click', CommentOriginalTextMessage.ClickedToggle())
              .children(expanded ? 'Show less' : 'Show more')
          : null,
      )
  },
})
