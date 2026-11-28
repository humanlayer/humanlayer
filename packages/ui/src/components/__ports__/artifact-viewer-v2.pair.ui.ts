import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { MessageSquarePlus, X } from 'lucide'

import { ArtifactDocument } from '../../artifact-viewer-v2/layout/ArtifactDocument.ui'
import { ArtifactViewerV2 } from '../../artifact-viewer-v2/layout/ArtifactViewerV2.ui'
import type { CountedOutlineItem } from '../../artifact-viewer-v2/toc/comment-counts'
import { ArtifactOutline } from '../../artifact-viewer-v2/toc/ArtifactOutline.ui'
import { SelectionToolbar } from '../../artifact-viewer-v2/toolbar/SelectionToolbar.ui'
import { ArtifactFocusHotkeyLegend } from '../../artifact-viewer-v2/viewer/ArtifactFocusHotkeyLegend.ui'
import { Icon } from '../../effect-ui/icon'
import { Button } from '../button.ui'

const Message = UiSchema.TaggedEnum({ Noop: {} })

const item = (
  id: string,
  level: 1 | 2 | 3,
  text: string,
  pos: number,
  commentCount = 0,
  children: CountedOutlineItem[] = [],
): CountedOutlineItem => ({ id, level, text, pos, commentCount, children })

export const nestedItems: CountedOutlineItem[] = [
  item('h1-research-artifact-viewer', 1, 'Research: Artifact Viewer', 0, 0, [
    item('h2-summary', 2, 'Summary', 12, 1),
    item('h2-detailed-findings', 2, 'Detailed Findings', 40, 0, [
      item('h3-selection-plumbing', 3, 'Selection plumbing', 60, 4),
      item(
        'h3-a-very-long-heading',
        3,
        'A very long heading title that should truncate instead of wrapping the outline row onto multiple lines',
        90,
        18,
      ),
    ]),
    item('h2-open-questions', 2, 'Open Questions', 120, 0),
  ]),
  item('h1-appendix', 1, 'Appendix', 150, 2, [item('h2-open-questions-2', 2, 'Open Questions', 170, 1)]),
]

export const OutlineDemo = Html.component({
  name: 'ArtifactOutlinePairDemo',
  props: Schema.Struct({ active: Schema.NullOr(Schema.String), empty: Schema.Boolean }),
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: { Noop: ($) => $.model },
  view: (h) =>
    h.div
      .attr('style', 'height: 24rem; display: flex')
      .children(
        ArtifactOutline(h, {
          items: h.props.empty ? [] : nestedItems,
          activeItemId: h.props.active,
          onItemClick: () => Message.Noop(),
        }),
      ),
})

export const ToolbarDemo = Html.component({
  name: 'SelectionToolbarPairDemo',
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: { Noop: ($) => $.model },
  view: (h) =>
    h.div
      .attr('style', 'height: 12rem; position: relative')
      .children(
        SelectionToolbar(h, {
          rect: { top: 96, left: 240, width: 160, right: 400 },
          children: [
            Button(h, { variant: 'ghost', size: 'sm' })
              .on('click', Message.Noop())
              .children(Icon(h, 'MessageSquarePlus', MessageSquarePlus, { class: 'mr-1 h-3.5 w-3.5' }), 'Comment'),
            Button(h, { variant: 'ghost', size: 'icon' })
              .attr('aria-label', 'Dismiss selection')
              .on('click', Message.Noop())
              .children(Icon(h, 'X', X, { class: 'h-3.5 w-3.5' })),
          ],
        }),
      ),
})

export const LegendDemo = Html.component({
  name: 'ArtifactFocusHotkeyLegendPairDemo',
  props: Schema.Struct({ collapsed: Schema.Boolean }),
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: { Noop: ($) => $.model },
  view: (h) =>
    h.div
      .attr('style', 'position: relative; height: 24rem; width: 24rem')
      .children(
        ArtifactFocusHotkeyLegend(h, { collapsed: h.props.collapsed, onToggle: () => Message.Noop() }),
      ),
})

export const ShellDemo = Html.component({
  name: 'ArtifactViewerShellPairDemo',
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: { Noop: ($) => $.model },
  view: (h) =>
    ArtifactViewerV2(h, { class: 'h-64 w-96' }).children(
      ArtifactDocument(h, { class: 'p-2' }).children(h.p.children('Document body')),
    ),
})
