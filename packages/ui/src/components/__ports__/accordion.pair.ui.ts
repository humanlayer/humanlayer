import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { Accordion, AccordionContent, AccordionItem, AccordionRoot, AccordionTrigger } from '../accordion.ui'

const items = [
  { value: 'one', title: 'First section', body: 'Body of the first section.' },
  { value: 'two', title: 'Second section', body: 'Body of the second section.' },
  { value: 'three', title: 'Third section', body: 'Body of the third section.' },
] as const

export const AccordionPairDemo = Html.component({
  name: 'AccordionPairDemo',
  props: Schema.Struct({
    type: Schema.Literals(['single', 'multiple']),
    defaultValue: Schema.optional(Schema.Union([Schema.String, Schema.Array(Schema.String)])),
    collapsible: Schema.optional(Schema.Boolean),
    disabled: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    Accordion(h, {
      props: {
        type: h.props.type,
        defaultValue: h.props.defaultValue,
        collapsible: h.props.collapsible,
        disabled: h.props.disabled,
      },
      onEmit: { Toggled: () => undefined },
      view: (accordion) =>
        AccordionRoot(accordion, h.div.class('w-80 border border-border bg-card font-mono')).children(
          items.map((entry) =>
            AccordionItem(h, {
              value: entry.value,
              class: 'px-2',
              children: (item) => [
                AccordionTrigger(h, item, { children: [entry.title] }),
                AccordionContent(h, item, { children: [entry.body] }),
              ],
            }),
          ),
        ),
    }),
})
