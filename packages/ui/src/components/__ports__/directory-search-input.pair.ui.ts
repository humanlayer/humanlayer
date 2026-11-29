import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { DirectorySearchInput } from '../directory-search-input.ui'

const DemoMessage = UiSchema.TaggedEnum({ RequestedValue: { value: Schema.String } })

// The controlled `value` lives in the demo, as a form's state did for the React component.
export const DirectorySearchInputPairDemo = Html.component({
  name: 'DirectorySearchInputPairDemo',
  props: Schema.Struct({
    initialValue: Schema.optional(Schema.String),
    placeholder: Schema.optional(Schema.String),
    recentDirectories: Schema.optional(Schema.Array(Schema.String)),
    class: Schema.optional(Schema.String),
    disabled: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({ value: Schema.String }),
  message: DemoMessage,
}).make({
  init: ($) => ({ value: $.props.initialValue ?? '' }),
  update: { RequestedValue: ($, { value }) => $.evolve({ value }) },
  view: (h, model) =>
    DirectorySearchInput(h, {
      props: {
        value: model.value,
        placeholder: h.props.placeholder,
        recentDirectories: h.props.recentDirectories,
        class: h.props.class,
        disabled: h.props.disabled,
      },
      onEmit: { RequestedValue: ({ value }) => DemoMessage.RequestedValue({ value }) },
    }),
})
