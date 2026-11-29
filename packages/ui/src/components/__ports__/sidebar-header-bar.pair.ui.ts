import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { SidebarHeaderBar } from '../sidebar/SidebarHeaderBar.ui'

const Message = UiSchema.TaggedEnum({ ClickedSearch: {}, ClickedCreateTask: {} })

export const SidebarHeaderBarDemo = Html.component({
  name: 'SidebarHeaderBarDemo',
  props: Schema.Struct({ canCreateTask: Schema.Boolean, withLeadingAction: Schema.Boolean, width: Schema.Number }),
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: { ClickedSearch: ($) => $.model, ClickedCreateTask: ($) => $.model },
  view: (h) =>
    h.div.style({ width: `${h.props.width}px` }).children(
      SidebarHeaderBar(h, {
        onOpenCommandPalette: Message.ClickedSearch(),
        onCreateTask: h.props.canCreateTask ? Message.ClickedCreateTask() : undefined,
        leadingAction: h.props.withLeadingAction ? [h.span.class('text-xs').children('Lead')] : undefined,
      }),
    ),
})
