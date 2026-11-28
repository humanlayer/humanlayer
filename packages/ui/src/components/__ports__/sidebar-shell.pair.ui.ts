import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { SidebarFooterBar } from '../sidebar/SidebarFooterBar.ui'
import { SidebarScrollArea } from '../sidebar/SidebarScrollArea.ui'
import { SidebarShell } from '../sidebar/SidebarShell.ui'

export const SidebarShellDemo = Html.component({
  name: 'SidebarShellDemo',
  props: Schema.Struct({}),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div
      .class('h-80 w-64 border border-border')
      .children(
        SidebarShell(h).children(
          h.div.class('px-3 py-2 text-xs').children('Header'),
          SidebarScrollArea(h).children(
            Array.from({ length: 30 }, (_, index) => h.div.key(String(index)).class('px-3 py-1 text-sm').children(`Row ${index}`)),
          ),
          SidebarFooterBar(h).children(h.span.children('Footer'), h.span.children('v1')),
        ),
      ),
})
