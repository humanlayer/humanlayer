import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { WeekRangeSelector } from '../charts/week-range-selector.ui'

const Range = Schema.Literals([4, 8, 12])

const Message = UiSchema.TaggedEnum({ ChangedRange: { value: Range } })

export const WeekRangeSelectorPair = Html.component({
  name: 'WeekRangeSelectorPair',
  props: Schema.Struct({
    value: Range,
    available: Schema.optional(Schema.Array(Range)),
    describedBy: Schema.optional(Schema.String),
    class: Schema.optional(Schema.String),
  }),
  model: Schema.Struct({ value: Range }),
  message: Message,
}).make({
  init: ({ props }) => ({ value: props.value }),
  update: { ChangedRange: ($, { value }) => $.evolve({ value }) },
  view: (h, model) =>
    WeekRangeSelector(h, {
      value: model.value,
      available: h.props.available,
      describedBy: h.props.describedBy,
      class: h.props.class,
      onChange: (value) => Message.ChangedRange({ value }),
    }),
})
