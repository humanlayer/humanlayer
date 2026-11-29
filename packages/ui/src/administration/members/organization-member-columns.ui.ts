import type { Html } from '@effect/ui/html'
import type { MenuItem } from '@effect/ui-kit/Menu'
import type { ColumnDef } from '@tanstack/react-table'
import { ArrowUpDown, Ellipsis } from 'lucide'

import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '../../components/avatar.ui'
import { Badge } from '../../components/badge.ui'
import { Button } from '../../components/button.ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/dropdown-menu.ui'
import { Switch } from '../../components/switch.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger } from '../../components/tooltip.ui'
import { Icon } from '../../effect-ui/icon'
import { formatCompactRelativeTime, formatLocalAbsoluteTime } from '../../lib/time-format'
import { cn } from '../../lib/utils'
import type { OrganizationMember } from '../member'
import { getMemberDisplayName, getMemberInitials } from '../member'
import { MemberStatusBadge } from './MemberStatusBadge.ui'

// The actions are messages, not callbacks. `onSortJoined(descending)` replaces `column.toggleSorting(...)` on the Joined header:
// the caller writes the new sorting back into the `DataTable`'s `sorting`.
export type OrganizationMemberColumnActions<Msg> = {
  readonly onSelect: (user: OrganizationMember) => Msg
  readonly onChangeRole: (user: OrganizationMember) => Msg
  readonly onReactivate: (user: OrganizationMember) => Msg
  readonly onRequestLifecycleAction: (action: 'deactivate' | 'remove', user: OrganizationMember) => Msg
  readonly onSortJoined: (descending: boolean) => Msg
  readonly rolePending: boolean
  readonly reactivatePending: boolean
  readonly deactivatePending: boolean
  readonly removePending: boolean
  /** Renders the per-user Advanced Metrics opt-in column when set (org has the feature on). */
  readonly metricsAdvanced?: {
    readonly onToggle: (user: OrganizationMember, enabled: boolean) => Msg
    readonly pending: boolean
  }
}

type RowPending = Pick<
  OrganizationMemberColumnActions<unknown>,
  'rolePending' | 'reactivatePending' | 'deactivatePending' | 'removePending'
>

const rowMenuItems = (user: OrganizationMember, pending: RowPending): ReadonlyArray<MenuItem> => {
  const isInactive = user.status === 'inactive'
  const lifecycle: ReadonlyArray<MenuItem> = isInactive
    ? [{ value: 'reactivate', label: 'Reactivate user', disabled: pending.reactivatePending }]
    : []
  const deactivate: ReadonlyArray<MenuItem> = isInactive
    ? []
    : [{ value: 'deactivate', label: 'Deactivate user', disabled: pending.deactivatePending }]
  return [
    { value: 'view', label: 'View details' },
    {
      value: 'change-role',
      label: `Change to ${user.role === 'admin' ? 'Member' : 'Admin'}`,
      disabled: pending.rolePending,
    },
    ...lifecycle,
    ...deactivate,
    { value: 'remove', label: 'Remove from organization', disabled: pending.removePending },
  ]
}

// A column's `header` and `cell` return a function of `h`, as `DataTable.ui` renders them: `createOrganizationMemberColumns<Msg>(actions)`.
export function createOrganizationMemberColumns<Msg>(
  actions: OrganizationMemberColumnActions<Msg>,
): ColumnDef<OrganizationMember>[] {
  const metricsAdvanced = actions.metricsAdvanced
  const metricsAdvancedColumn: ColumnDef<OrganizationMember>[] = metricsAdvanced
    ? [
        {
          accessorKey: 'metricsAdvancedEnabled',
          header: () => (h: Html.H<Msg>) => h.span.class('hidden sm:inline').children('Advanced Metrics'),
          cell:
            ({ row }) =>
            (h: Html.H<Msg>) =>
              h.div
                .class('hidden sm:block')
                .children(
                  Switch(h, {
                    checked: row.original.metricsAdvancedEnabled,
                    onCheckedChange: (checked) => metricsAdvanced.onToggle(row.original, checked),
                    disabled: metricsAdvanced.pending,
                  }).attr('aria-label', `Advanced metrics for ${row.original.email}`),
                ),
        },
      ]
    : []

  return [
    {
      id: 'user',
      header: 'User',
      cell:
        ({ row }) =>
        (h: Html.H<Msg>) => {
          const user = row.original
          const fullName = getMemberDisplayName(user)
          const isInactive = user.status === 'inactive'
          return h.div
            .class('flex items-center space-x-2 sm:space-x-3 min-w-0 cursor-pointer group')
            .attrs({ role: 'button', tabindex: '0' })
            .on('click', actions.onSelect(user))
            .on('keydown', ({ key }) => (key === 'Enter' || key === ' ' ? actions.onSelect(user) : undefined))
            .children(
              Avatar(h, {
                key: `avatar-${user.id}`,
                props: { src: user.profilePictureUrl ?? '' },
                view: (avatar) =>
                  AvatarRoot(h, avatar, {
                    class: cn('h-8 w-8 shrink-0 group-hover:border', isInactive && 'opacity-60 grayscale'),
                  }).children(
                    AvatarImage(h, avatar, { alt: fullName }),
                    AvatarFallback(h, avatar)?.children(getMemberInitials(user)),
                  ),
              }),
              h.div.class('flex flex-col min-w-0').children(
                h.div.class('flex items-center gap-2').children(
                  h.span
                    .class(
                      cn('font-medium text-sm truncate group-hover:underline', isInactive && 'text-muted-foreground'),
                    )
                    .children(fullName),
                  Badge(h, {
                    variant: user.role === 'admin' ? 'default' : 'secondary',
                    class: 'sm:hidden shrink-0',
                  }).children(user.role),
                  h.span.class('sm:hidden shrink-0').children(MemberStatusBadge(h, { status: user.status })),
                ),
                h.span.class('text-xs text-muted-foreground truncate').children(user.email),
              ),
            )
        },
    },
    {
      accessorKey: 'status',
      header: () => (h: Html.H<Msg>) => h.span.class('hidden sm:inline').children('Status'),
      filterFn: 'equalsString',
      cell:
        ({ row }) =>
        (h: Html.H<Msg>) =>
          h.div.class('hidden sm:block').children(MemberStatusBadge(h, { status: row.original.status })),
    },
    {
      accessorKey: 'role',
      header: () => (h: Html.H<Msg>) => h.span.class('hidden sm:inline').children('Role'),
      cell:
        ({ row }) =>
        (h: Html.H<Msg>) => {
          const role = row.getValue<string>('role')
          return h.div
            .class('hidden sm:block')
            .children(Badge(h, { variant: role === 'admin' ? 'default' : 'secondary' }).children(role))
        },
    },
    {
      accessorKey: 'createdAt',
      header:
        ({ column }) =>
        (h: Html.H<Msg>) =>
          Button(h, { variant: 'ghost', class: 'hidden md:inline-flex' })
            .on('click', actions.onSortJoined(column.getIsSorted() === 'asc'))
            .children('Joined', Icon(h, 'ArrowUpDown', ArrowUpDown, { class: 'ml-2 h-4 w-4' })),
      cell:
        ({ row }) =>
        (h: Html.H<Msg>) => {
          const createdAt = row.getValue<string>('createdAt')
          return Tooltip(h, {
            key: `created-${row.original.id}`,
            props: {},
            view: (tooltip) =>
              TooltipSpanTrigger(tooltip, h.span.class('hidden cursor-help md:block')).children(
                formatCompactRelativeTime(createdAt),
                TooltipContent(h, tooltip, { children: [formatLocalAbsoluteTime(createdAt)] }),
              ),
          })
        },
    },
    ...metricsAdvancedColumn,
    {
      id: 'actions',
      cell:
        ({ row }) =>
        (h: Html.H<Msg>) => {
          const user = row.original
          const isInactive = user.status === 'inactive'
          const pick = (value: string) => {
            switch (value) {
              case 'view':
                return actions.onSelect(user)
              case 'change-role':
                return actions.onChangeRole(user)
              case 'reactivate':
                return actions.onReactivate(user)
              case 'deactivate':
                return actions.onRequestLifecycleAction('deactivate', user)
              case 'remove':
                return actions.onRequestLifecycleAction('remove', user)
              default:
                return undefined
            }
          }
          // The popup is drawn before the trigger, so the closure returns both under one `display: contents` element (the cell's `<td>` is the trigger's parent in React).
          return DropdownMenu(h, {
            key: `actions-${user.id}`,
            props: { items: rowMenuItems(user, actions), align: 'end' },
            onEmit: {
              RequestedOpen: () => undefined,
              RequestedClose: () => undefined,
              Picked: ({ value }) => pick(value),
            },
            view: (menu) =>
              h.div.class('contents').children(
                DropdownMenuContent(h, menu, {
                  children: [
                    DropdownMenuLabel(h).children('Actions'),
                    DropdownMenuItem(h, menu, { value: 'view', children: ['View details'] }),
                    DropdownMenuSeparator(h, menu).key('separator-view'),
                    DropdownMenuItem(h, menu, {
                      value: 'change-role',
                      children: [`Change to ${user.role === 'admin' ? 'Member' : 'Admin'}`],
                    }),
                    isInactive
                      ? DropdownMenuItem(h, menu, { value: 'reactivate', children: ['Reactivate user'] })
                      : null,
                    DropdownMenuSeparator(h, menu).key('separator-lifecycle'),
                    isInactive
                      ? null
                      : DropdownMenuItem(h, menu, {
                          value: 'deactivate',
                          variant: 'destructive',
                          children: ['Deactivate user'],
                        }),
                    DropdownMenuItem(h, menu, {
                      value: 'remove',
                      variant: 'destructive',
                      children: ['Remove from organization'],
                    }),
                  ],
                }),
                DropdownMenuTrigger(
                  menu,
                  Button(h, { variant: 'ghost', class: 'h-8 w-8 p-0' }).attr(
                    'id',
                    h.id('member-actions-trigger', user.id),
                  ),
                ).children(
                  h.span.class('sr-only').children('Open menu'),
                  Icon(h, 'Ellipsis', Ellipsis, { class: 'h-4 w-4' }),
                ),
              ),
          })
        },
    },
  ]
}
