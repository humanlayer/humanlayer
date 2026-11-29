import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { CommentApproximateMarkerOverlayV2 } from './CommentApproximateMarkerOverlayV2.ui'
import { CommentGutterOverlayV2 } from './CommentGutterOverlayV2.ui'
import { CommentRangeRailOverlayV2 } from './CommentRangeRailOverlayV2.ui'

it('draws an empty gutter that is hidden from assistive tech', () =>
  Effect.runPromise(
    HtmlServer.renderToHtml(CommentGutterOverlayV2, { editor: null, items: [] }).pipe(
      Effect.map(({ html }) => {
        expect(html).toContain('class="artifact-viewer-v2-comment-gutter"')
        expect(html).toContain('aria-hidden="true"')
      }),
    ),
  ))

it('draws an empty marker overlay', () =>
  Effect.runPromise(
    HtmlServer.renderToHtml(CommentApproximateMarkerOverlayV2, { editor: null, markers: [] }).pipe(
      Effect.map(({ html }) => {
        expect(html).toContain('class="artifact-viewer-v2-approximate-marker-overlay"')
      }),
    ),
  ))

it('draws an empty rail overlay that is hidden from assistive tech', () =>
  Effect.runPromise(
    HtmlServer.renderToHtml(CommentRangeRailOverlayV2, { editor: null, ranges: [] }).pipe(
      Effect.map(({ html }) => {
        expect(html).toContain('class="artifact-viewer-v2-comment-rail-overlay"')
        expect(html).toContain('aria-hidden="true"')
      }),
    ),
  ))
