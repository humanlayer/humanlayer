import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { Label } from '../label.ui'

export const LabelPairDemo = Html.component({
  name: 'LabelPairDemo',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => h.div.class('flex flex-col gap-4 p-4').children(
    Label(h).attr('for', 'pair-email').children('Email'),
    Label(h, { class: 'text-destructive' }).children('Custom class'),
    h.div.class('group flex flex-col gap-2').attr('data-disabled', 'true').children(Label(h).children('Group disabled')),),
})
