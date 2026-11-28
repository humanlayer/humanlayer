import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { CompanyLogo } from '../company-logo.ui'

const Message = UiSchema.TaggedEnum({ Noop: {} })

export const CompanyLogoDemo = Html.component({
  name: 'CompanyLogoDemo',
  props: Schema.Struct({}),
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: { Noop: ($) => $.model },
  view: (h) => h.div.class('flex gap-4').children(
      CompanyLogo(h, { domain: 'anthropic.com', class: 'h-8 w-8' }),
      CompanyLogo(h, { domain: 'github.com' }),
    ),
})
