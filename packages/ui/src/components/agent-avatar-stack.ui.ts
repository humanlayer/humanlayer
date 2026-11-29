import type { Html } from '@effect/ui/html'

import humanlayerLogo from '../assets/humanlayer-logo.png'
import { getInitials } from '../lib/comment-utils'
import { cn } from '../lib/utils'
import { Avatar, AvatarFallback, AvatarGroup, AvatarImage, AvatarRoot } from './avatar.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger } from './tooltip.ui'

// `AgentAvatarStack(h, { key?, authorDisplayName?, authorAvatarUrl?, authorFallbackId, class?, avatarClass?, withTooltip? })`.
// Its avatars and tooltip are headless owners: give a second stack under one parent its own `key`.
export const AgentAvatarStack = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly key?: string | undefined
    readonly authorDisplayName?: string | undefined
    readonly authorAvatarUrl?: string | undefined
    readonly authorFallbackId: string
    readonly class?: string | undefined
    readonly avatarClass?: string | undefined
    readonly withTooltip?: boolean | undefined
  },
) => {
  const prefix = input.key ?? 'agent-avatar-stack'
  const stack = AvatarGroup(h, { class: cn('*:data-[slot=avatar]:ring-0 -space-x-1.5', input.class) }).children(
    Avatar(h, {
      key: `${prefix}:author`,
      props: { src: input.authorAvatarUrl ?? '' },
      view: (avatar) =>
        AvatarRoot(h, avatar, { class: cn('shrink-0 border border-border', input.avatarClass) }).children(
          AvatarImage(h, avatar, { alt: input.authorDisplayName ?? '', class: 'absolute inset-0 object-cover' }),
          AvatarFallback(h, avatar, { class: 'text-[8px]' })?.children(
            getInitials(input.authorDisplayName ?? input.authorFallbackId),
          ),
        ),
    }),
    Avatar(h, {
      key: `${prefix}:agent`,
      props: { src: humanlayerLogo },
      view: (avatar) =>
        AvatarRoot(h, avatar, { class: cn('shrink-0 border border-border bg-background', input.avatarClass) }).children(
          AvatarImage(h, avatar, { alt: 'HumanLayer agent', class: 'absolute inset-0 object-cover' }),
          AvatarFallback(h, avatar, { class: 'text-[8px]' })?.children('HL'),
        ),
    }),
  )

  if (input.withTooltip === false) {
    return stack
  }

  return Tooltip(h, {
    key: input.key,
    props: {},
    view: (tooltip) =>
      TooltipSpanTrigger(tooltip, h.span.class('inline-flex')).children(
        stack,
        TooltipContent(h, tooltip, { children: [`${input.authorDisplayName ?? 'Someone'}'s agent`] }),
      ),
  })
}
