import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ColumnDef } from '@tanstack/react-table'
import { Schema } from 'effect'
import { ArrowUpDown, Plus, Trash2 } from 'lucide'

import { Badge } from '../components/badge.ui'
import { Button } from '../components/button.ui'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/card.ui'
import { Input } from '../components/input.ui'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/select.ui'
import { Tooltip, TooltipContent, TooltipDivTrigger } from '../components/tooltip.ui'
import { Icon } from '../effect-ui/icon'
import { opaque } from '../effect-ui/opaque'
import { formatCompactRelativeTime, formatLocalAbsoluteTime } from '../lib/time-format'
import { DataTable } from './DataTable.ui'
import type { OrganizationInvitation } from './member'

export const InvitationsTableProps = Schema.Struct({
  invitations: Schema.Array(opaque<OrganizationInvitation>()),
  isLoading: Schema.Boolean,
  // React showed the retry block for any truthy `error`.
  error: Schema.optional(opaque<unknown>()),
  isRevokePending: Schema.Boolean,
})

export const InvitationsTableEvents = UiSchema.TaggedEnum({
  RequestedRetry: {},
  RequestedRevoke: { invitationId: Schema.String },
  RequestedOpenInviteDialog: {},
})

const InvitationsTableMessage = UiSchema.TaggedEnum({
  ClickedSortColumn: { id: Schema.String },
  UpdatedGlobalFilter: { value: Schema.String },
  PickedStatusFilter: { value: Schema.String },
  ClickedRevoke: { invitationId: Schema.String },
  ClickedInvite: {},
  ClickedRetry: {},
})
type InvitationsTableMessage = typeof InvitationsTableMessage.Type

const STATUS_FILTERS = ['all', 'pending', 'accepted', 'revoked', 'expired']

const STATUS_ITEMS = STATUS_FILTERS.map((state) => ({
  value: state,
  label: state === 'all' ? 'All Statuses' : `${state[0]?.toUpperCase()}${state.slice(1)}`,
}))

const badgeVariantOf = (state: string) => {
  if (state === 'pending') {
    return 'outline'
  }
  return state === 'accepted' ? 'default' : 'destructive'
}

// `column.toggleSorting(column.getIsSorted() === 'asc')`: a column sorted ascending flips to descending, any other one starts ascending, and only one column sorts at a time.
const toggledSorting = (sorting: ReadonlyArray<{ readonly id: string; readonly desc: boolean }>, id: string) => [
  { id, desc: sorting.find((sort) => sort.id === id)?.desc === false },
]

// A header that sorts: the click sends a message, and the caller writes the new sorting back into the table's `sorting`.
const sortHeader =
  <Msg>(label: string, id: string, onSort: (id: string) => Msg) =>
  () =>
  (h: Html.H<Msg>) =>
    Button(h, { variant: 'ghost' })
      .on('click', onSort(id))
      .children(label, Icon(h, 'ArrowUpDown', ArrowUpDown, { class: 'ml-2 h-4 w-4' }))

const createInvitationColumns = <Msg>(input: {
  readonly isRevokePending: boolean
  readonly onSort: (id: string) => Msg
  readonly onRevoke: (invitationId: string) => Msg
}): ColumnDef<OrganizationInvitation>[] => [
  {
    accessorKey: 'email',
    header: sortHeader('Email', 'email', input.onSort),
    cell:
      ({ row }) =>
      (h: Html.H<Msg>) =>
        h.div.class('pl-2').children(row.getValue<string>('email')),
  },
  {
    accessorKey: 'state',
    header: 'Status',
    filterFn: 'equalsString',
    cell:
      ({ row }) =>
      (h: Html.H<Msg>) => {
        const state = row.getValue<string>('state')
        return Badge(h, { variant: badgeVariantOf(state) }).children(state)
      },
  },
  {
    accessorKey: 'createdAt',
    header: sortHeader('Created', 'createdAt', input.onSort),
    cell:
      ({ row }) =>
      (h: Html.H<Msg>) => {
        const createdAt = row.getValue<string>('createdAt')
        return Tooltip(h, {
          key: `created-${row.original.id}`,
          props: {},
          view: (tooltip) =>
            TooltipDivTrigger(tooltip, h.div.class('cursor-help pl-2')).children(
              formatCompactRelativeTime(createdAt),
              TooltipContent(h, tooltip, { children: [formatLocalAbsoluteTime(createdAt)] }),
            ),
        })
      },
  },
  {
    accessorKey: 'expiresAt',
    header: sortHeader('Expires', 'expiresAt', input.onSort),
    cell:
      ({ row }) =>
      (h: Html.H<Msg>) => {
        const expiresAt = row.getValue<string | undefined>('expiresAt')
        if (!expiresAt) {
          return h.div.class('pl-2').children('Never')
        }
        const date = new Date(expiresAt)
        return h.div
          .class('pl-2')
          .children(h.span.class(date < new Date() ? 'text-destructive' : '').children(date.toLocaleDateString()))
      },
  },
  {
    id: 'actions',
    cell: ({ row }) =>
      row.original.state === 'pending'
        ? (h: Html.H<Msg>) =>
            Button(h, { variant: 'ghost', size: 'icon' })
              .attr('aria-label', `Revoke invitation for ${row.original.email}`)
              .on('click', input.onRevoke(row.original.id))
              .disabled(input.isRevokePending)
              .children(Icon(h, 'Trash2', Trash2, { class: 'h-4 w-4' }))
        : null,
  },
]

// The invitations card: search, a status filter and the table. Sorting and filtering are kept here, as the React component kept them.
// Draw it as `InvitationsTable(h, { props: {...}, onEmit: { RequestedRetry, RequestedRevoke: ({ invitationId }) => msg, RequestedOpenInviteDialog } })`.
export const InvitationsTable = Html.component({
  name: 'InvitationsTable',
  props: InvitationsTableProps,
  model: Schema.Struct({
    sorting: Schema.Array(Schema.Struct({ id: Schema.String, desc: Schema.Boolean })),
    statusFilter: Schema.String,
    globalFilter: Schema.String,
  }),
  message: InvitationsTableMessage,
  events: InvitationsTableEvents,
  restore: false,
}).make({
  init: () => ({ sorting: [], statusFilter: 'all', globalFilter: '' }),
  update: {
    ClickedSortColumn: ($, { id }) => $.evolve({ sorting: toggledSorting($.model.sorting, id) }),
    UpdatedGlobalFilter: ($, { value }) => $.evolve({ globalFilter: value }),
    PickedStatusFilter: ($, { value }) => $.evolve({ statusFilter: value }),
    ClickedRevoke: ($, { invitationId }) => $.emit(InvitationsTableEvents.RequestedRevoke({ invitationId })),
    ClickedInvite: ($) => $.emit(InvitationsTableEvents.RequestedOpenInviteDialog()),
    ClickedRetry: ($) => $.emit(InvitationsTableEvents.RequestedRetry()),
  },
  view: (h, model) => {
    const { invitations, isLoading, error, isRevokePending } = h.props
    const columns = createInvitationColumns<InvitationsTableMessage>({
      isRevokePending,
      onSort: (id) => InvitationsTableMessage.ClickedSortColumn({ id }),
      onRevoke: (invitationId) => InvitationsTableMessage.ClickedRevoke({ invitationId }),
    })

    return Card(h, { class: 'p-4' }).children(
      CardHeader(h).children(
        CardTitle(h).children('Invitations'),
        CardDescription(h).children('Manage pending and completed invitations'),
      ),
      CardContent(h).children(
        h.div
          .class('space-y-4')
          .children(
            h.div
              .class('flex flex-col gap-2 sm:flex-row sm:justify-between')
              .children(
                Select(h, {
                  props: { items: STATUS_ITEMS, value: model.statusFilter, placeholder: 'Filter by status' },
                  onEmit: {
                    RequestedOpen: () => undefined,
                    RequestedClose: () => undefined,
                    Picked: ({ value }) => InvitationsTableMessage.PickedStatusFilter({ value }),
                  },
                  view: (select) =>
                    h.div.class('flex flex-1 flex-col gap-2 sm:flex-row').children(
                      Input(h)
                        .attr('placeholder', 'Search by email...')
                        .class('sm:max-w-sm')
                        .value(model.globalFilter)
                        .on('input', ({ value }) => InvitationsTableMessage.UpdatedGlobalFilter({ value })),
                      SelectContent(h, select, {
                        children: STATUS_ITEMS.map((item) =>
                          SelectItem(h, select, { value: item.value, children: [item.label] }),
                        ),
                      }),
                      SelectTrigger(h, select, {
                        class: 'w-full sm:w-[180px]',
                        children: [SelectValue(h, select)],
                      }),
                    ),
                }),
                Button(h)
                  .on('click', InvitationsTableMessage.ClickedInvite())
                  .children(Icon(h, 'Plus', Plus, { class: 'h-4 w-4' }), 'Invite New User'),
              ),
            error
              ? h.div
                  .class('space-y-3 py-8 text-center text-sm text-muted-foreground')
                  .attr('role', 'alert')
                  .children(
                    h.p.children('Unable to load invitations.'),
                    Button(h, { variant: 'outline', size: 'sm' })
                      .on('click', InvitationsTableMessage.ClickedRetry())
                      .children('Retry'),
                  )
              : DataTable(h, {
                  columns,
                  data: [...invitations],
                  sorting: [...model.sorting],
                  columnFilters: model.statusFilter === 'all' ? [] : [{ id: 'state', value: model.statusFilter }],
                  globalFilter: model.globalFilter,
                  isLoading,
                }),
          ),
      ),
    )
  },
})
