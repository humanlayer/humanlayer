import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'

import { cn } from '../../lib/utils'

// Chain `.ref(...)` on the result for the rail's scroll element; leave `children` out for the empty state.
export const ArtifactReviewRail = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  input: {
    readonly children?: C | null | undefined
    readonly class?: string | undefined
  },
) =>
  h.aside
    .attr('aria-label', 'Review comments')
    .class(cn('artifact-viewer-v2-review-rail', input.class))
    .children(input.children ?? h.p.class('artifact-viewer-v2-review-rail-empty').children('No comments yet'))
