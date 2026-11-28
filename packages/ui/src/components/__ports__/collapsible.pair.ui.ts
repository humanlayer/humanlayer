import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { Collapsible, CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from '../collapsible.ui'

export const CollapsiblePairDemo = Html.component({
  name: 'CollapsiblePairDemo',
  props: Schema.Struct({
    defaultOpen: Schema.optional(Schema.Boolean),
    open: Schema.optional(Schema.Boolean),
    disabled: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    Collapsible(h, {
      props: { defaultOpen: h.props.defaultOpen, open: h.props.open, disabled: h.props.disabled },
      onEmit: { Toggled: () => undefined },
      view: (collapsible) =>
        CollapsibleRoot(collapsible, h.div.class('w-80 space-y-2')).children(
          CollapsibleTrigger(
            collapsible,
            h.button.class(
              'flex w-full items-center justify-between rounded-md border border-border bg-muted/20 px-3 py-2 text-left text-xs font-medium uppercase tracking-wide',
            ),
          ).children('Toggle section'),
          CollapsibleContent(collapsible, h.div.class('rounded-md border border-border p-3 text-sm'))?.children(
            'Collapsible body text that appears while the section is open.',
          ),
        ),
    }),
})
