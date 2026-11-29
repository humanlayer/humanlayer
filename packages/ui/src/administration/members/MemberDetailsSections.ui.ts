import type { Html } from '@effect/ui/html'
import { Power, RotateCcw, Trash2 } from 'lucide'

import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '../../components/avatar.ui'
import { Badge } from '../../components/badge.ui'
import { Button } from '../../components/button.ui'
import { Separator } from '../../components/separator.ui'
import { Icon } from '../../effect-ui/icon'
import { cn } from '../../lib/utils'
import type { OrganizationMember } from '../member'
import { getMemberDisplayName, getMemberInitials } from '../member'
import { MemberStatusBadge } from './MemberStatusBadge.ui'

// The profile block, as the three siblings React drew in a fragment: spread or pass the array to `.children(...)`.
// `MemberDetailsProfile(h, { user })`
export const MemberDetailsProfile = <Msg>(h: Html.H<Msg>, input: { readonly user: OrganizationMember }) => {
  const user = input.user
  const inactive = user.status === 'inactive'
  const name = getMemberDisplayName(user)
  return [
    h.div.class('flex items-center space-x-4').children(
      Avatar(h, {
        key: 'member-details-profile-avatar',
        props: { src: user.profilePictureUrl ?? '' },
        view: (avatar) =>
          AvatarRoot(h, avatar, { class: cn('h-12 w-12', inactive && 'opacity-60 grayscale') }).children(
            AvatarImage(h, avatar, { alt: name }),
            AvatarFallback(h, avatar)?.children(getMemberInitials(user)),
          ),
      }),
      h.div.children(
        h.h3.class(cn('font-semibold', inactive && 'text-muted-foreground')).children(name),
        h.p.class('text-sm text-muted-foreground').children(user.email),
      ),
    ),
    inactive
      ? h.div
          .class('border border-muted-foreground/30 bg-muted/20 p-3 text-sm text-muted-foreground')
          .children(
            Badge(h, { variant: 'outline', class: 'mb-2 border-muted-foreground/50 text-muted-foreground' }).children(
              'Deactivated',
            ),
            h.p.children('This user is not counted for billing and cannot log in to this organization.'),
          )
      : null,
    Separator(h),
  ]
}

// `onChangeRole` is the message the button sends.
export const MemberDetailsInformation = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly user: OrganizationMember
    readonly statsLoading: boolean
    readonly sessions: number
    readonly comments: number
    readonly activeWeeks: number
    readonly rolePending: boolean
    readonly onChangeRole: Msg
  },
) => {
  const { user, statsLoading, rolePending } = input
  const metric = (value: number) => (statsLoading ? 'Loading...' : String(value))
  return h.div.class('space-y-4').children(
    h.div.children(
      h.p.class('text-sm font-medium').children('Membership Status'),
      h.div.class('mt-1').children(MemberStatusBadge(h, { status: user.status })),
    ),
    h.div.children(
      h.p.class('text-sm font-medium').children('Role'),
      h.div
        .class('flex items-center gap-2 mt-1')
        .children(
          Badge(h, { variant: user.role === 'admin' ? 'default' : 'secondary' }).children(user.role),
          Button(h, { variant: 'outline', size: 'sm' })
            .on('click', input.onChangeRole)
            .disabled(rolePending)
            .children(rolePending ? 'Updating...' : `Change to ${user.role === 'admin' ? 'Member' : 'Admin'}`),
        ),
    ),
    h.div.children(
      h.p.class('text-sm font-medium').children('Member Since'),
      h.p
        .class('text-sm text-muted-foreground mt-1')
        .children(
          new Date(user.createdAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
        ),
    ),
    h.div.children(
      h.p.class('text-sm font-medium').children('User ID'),
      h.p.class('text-sm text-muted-foreground mt-1 font-mono').children(user.id),
    ),
    h.div.children(
      h.p.class('text-sm font-medium').children('Sessions'),
      h.p.class('text-sm text-muted-foreground mt-1').children(metric(input.sessions)),
    ),
    h.div.children(
      h.p.class('text-sm font-medium').children('Comments'),
      h.p.class('text-sm text-muted-foreground mt-1').children(metric(input.comments)),
    ),
    h.div.children(
      h.p.class('text-sm font-medium').children('Active Weeks'),
      h.p.class('text-sm text-muted-foreground mt-1').children(metric(input.activeWeeks)),
    ),
  )
}

// `onReactivate`, `onDeactivate` and `onRemove` are the messages the buttons send.
export const MemberLifecycleActions = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly inactive: boolean
    readonly reactivatePending: boolean
    readonly deactivatePending: boolean
    readonly removePending: boolean
    readonly onReactivate: Msg
    readonly onDeactivate: Msg
    readonly onRemove: Msg
  },
) =>
  h.div
    .class('space-y-2 pt-4')
    .children(
      input.inactive
        ? Button(h, { variant: 'outline', class: 'w-full' })
            .key('reactivate')
            .on('click', input.onReactivate)
            .disabled(input.reactivatePending)
            .children(
              Icon(h, 'RotateCcw', RotateCcw, { class: 'h-4 w-4 mr-2' }),
              input.reactivatePending ? 'Reactivating...' : 'Reactivate User',
            )
        : Button(h, { variant: 'destructive', class: 'w-full' })
            .key('deactivate')
            .on('click', input.onDeactivate)
            .disabled(input.deactivatePending)
            .children(Icon(h, 'Power', Power, { class: 'h-4 w-4 mr-2' }), 'Deactivate User'),
      Button(h, { variant: 'destructive', class: 'w-full' })
        .key('remove')
        .on('click', input.onRemove)
        .disabled(input.removePending)
        .children(Icon(h, 'Trash2', Trash2, { class: 'h-4 w-4 mr-2' }), 'Remove from Organization'),
    )
