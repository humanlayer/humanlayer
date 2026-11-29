import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { Search } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput, InputGroupText, InputGroupTextarea } from '../input-group.ui'

export const InputGroupPairDemo = Html.component({
  name: 'InputGroupPairDemo',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div.class('flex w-[360px] flex-col gap-4 p-4').children(
      InputGroup(h).children(
        InputGroupAddon(h).children(Icon(h, 'Search', Search)),
        InputGroupInput(h).attr('placeholder', 'Search'),
        InputGroupAddon(h, { align: 'inline-end' }).children(InputGroupButton(h).children('Go')),
      ),
      InputGroup(h).children(
        InputGroupInput(h).attr('placeholder', 'Domain'),
        InputGroupAddon(h, { align: 'inline-end' }).children(InputGroupText(h).children('.com')),
      ),
      InputGroup(h).children(
        InputGroupTextarea(h).attr('placeholder', 'Message'),
        InputGroupAddon(h, { align: 'block-end' }).children(InputGroupButton(h, { size: 'sm', variant: 'outline' }).children('Send')),
      ),
      InputGroup(h).children(
        InputGroupAddon(h, { align: 'block-start' }).children(InputGroupText(h).children('Title')),
        InputGroupInput(h).attr('aria-invalid', 'true'),
        InputGroupAddon(h, { align: 'inline-end' }).children(InputGroupButton(h, { size: 'icon-xs' }).children('x')),
      ),
    ),
})
