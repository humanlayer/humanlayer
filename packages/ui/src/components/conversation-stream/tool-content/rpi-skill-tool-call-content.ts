import type { Html } from '@effect/ui/html'

import type { SkillToolInput } from '../types'

export const RpiSkillToolCallContent = <Msg>(
  h: Html.H<Msg>,
  input: { readonly skillInput: SkillToolInput; readonly color: string },
) =>
  h.div
    .class('overflow-hidden text-sm relative top-[-2px]')
    .children(
      h.span
        .class('text-sm font-semibold whitespace-nowrap leading-none')
        .style({ color: input.color })
        .children(input.skillInput.skill),
      input.skillInput.args && h.div.class('text-foreground text-sm mt-1').children(input.skillInput.args),
    )
