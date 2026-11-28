import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { NotificationEmptyState, NotificationPanel } from '../notifications/NotificationPanel.ui'

export const NotificationPanelDemo = Html.component({
  name: 'NotificationPanelDemo',
  props: Schema.Struct({ empty: Schema.optional(Schema.Boolean) }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div
      .class('w-96 border border-border')
      .children(
        NotificationPanel(h, {
          count: h.props.empty === true ? 0 : 2,
          activeRowId: h.props.empty === true ? undefined : 'row-1',
          children:
            h.props.empty === true
              ? [NotificationEmptyState(h)]
              : [
                  h.div.attrs({ id: 'row-1', role: 'option' }).class('px-3 py-1 text-xs').children('First'),
                  h.div.attrs({ id: 'row-2', role: 'option' }).class('px-3 py-1 text-xs').children('Second'),
                ],
        }),
      ),
})
