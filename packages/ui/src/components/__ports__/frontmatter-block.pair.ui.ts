import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { FrontmatterBlock } from '../../markdown-viewer/FrontmatterNode.ui'

export const FRONTMATTER_SAMPLE: Record<string, unknown> = {
  title: 'Design notes',
  status: 'draft',
  tags: ['research', 'ui', 'effect'],
  owner: { name: 'dex', team: 'core' },
  count: 3,
}

export const FrontmatterBlockPairDemo = Html.component({
  name: 'FrontmatterBlockPairDemo',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div
      .class('w-[480px] p-4')
      .children(FrontmatterBlock(h, { props: { data: FRONTMATTER_SAMPLE } })),
})
