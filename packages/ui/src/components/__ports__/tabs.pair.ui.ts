import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { Tabs, TabsContent, TabsList, TabsRoot, TabsTrigger } from '../tabs.ui'

const tabs = [{ value: 'account' }, { value: 'password' }, { value: 'billing', disabled: true }]

export const TabsPairDemo = Html.component({
  name: 'TabsPairDemo',
  props: Schema.Struct({
    variant: Schema.optional(Schema.Literals(['boxed', 'underline'])),
    defaultValue: Schema.optional(Schema.String),
    value: Schema.optional(Schema.String),
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    Tabs(h, {
      props: { defaultValue: h.props.defaultValue, value: h.props.value, variant: h.props.variant, tabs },
      onEmit: { Selected: () => undefined },
      view: (tabsParts) =>
        TabsRoot(h, tabsParts, { class: 'w-96' }).children(
          TabsList(h, tabsParts).children(
            TabsTrigger(h, tabsParts, { value: 'account' }).children('Account'),
            TabsTrigger(h, tabsParts, { value: 'password' }).children('Password'),
            TabsTrigger(h, tabsParts, { value: 'billing' }).children('Billing'),
          ),
          TabsContent(h, tabsParts, { value: 'account' })?.children('Account settings panel.'),
          TabsContent(h, tabsParts, { value: 'password' })?.children('Password settings panel.'),
          TabsContent(h, tabsParts, { value: 'billing' })?.children('Billing panel.'),
        ),
    }),
})
