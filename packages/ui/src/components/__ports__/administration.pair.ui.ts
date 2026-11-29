import { Html } from '@effect/ui/html'
import type { ColumnDef } from '@tanstack/react-table'
import { Schema } from 'effect'

import { AccessRequestQueue } from '../../administration/AccessRequestQueue.ui'
import type { AccessRequestItem } from '../../administration/AccessRequestQueue'
import { DataTable } from '../../administration/DataTable.ui'
import { MemberStatusBadge } from '../../administration/members/MemberStatusBadge.ui'
import { Badge } from '../badge.ui'
import { Button } from '../button.ui'

export const ACCESS_REQUESTS: AccessRequestItem[] = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    requesterEmail: 'ada.lovelace@example.com',
    requesterName: 'Ada Lovelace',
    artifactId: '00000000-0000-4000-8000-0000000000a1',
    artifactTitle: 'Analytical engine notes',
    taskName: 'Plan the engine',
    requestedAt: '2020-01-02T03:04:05.000Z',
    status: 'pending',
    notificationStatus: 'scheduled',
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    requesterEmail: 'grace@example.com',
    requesterName: null,
    artifactId: null,
    artifactTitle: 'Compiler design',
    taskName: null,
    requestedAt: '2019-06-07T08:09:10.000Z',
    status: 'pending',
    notificationStatus: 'not_started',
  },
]

export interface PairRow {
  readonly id: string
  readonly name: string
  readonly role: string
  readonly joined: number
}

export const PAIR_ROWS: PairRow[] = [
  { id: 'a', name: 'Ada', role: 'admin', joined: 3 },
  { id: 'b', name: 'Grace', role: 'member', joined: 1 },
  { id: 'c', name: 'Linus', role: 'member', joined: 2 },
]

export const portColumns: ColumnDef<PairRow>[] = [
  { accessorKey: 'name', header: 'Name' },
  {
    accessorKey: 'role',
    header: 'Role',
    cell:
      ({ row }) =>
      (h: Html.H<never>) =>
        Badge(h, { variant: row.original.role === 'admin' ? 'default' : 'secondary' }).children(row.original.role),
  },
  {
    accessorKey: 'joined',
    header: () => (h: Html.H<never>) => Button(h, { variant: 'ghost' }).children('Joined'),
  },
]

export const AdministrationPairVariant = Schema.Literals([
  'badges',
  'queue-pending',
  'queue-archived',
  'queue-loading',
  'queue-error',
  'queue-empty',
  'table',
  'table-sorted',
  'table-loading',
  'table-empty',
])

export const AdministrationPairDemo = Html.component({
  name: 'AdministrationPairDemo',
  props: Schema.Struct({ variant: AdministrationPairVariant }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const queue = (input: {
      status: 'pending' | 'archived'
      requests: AccessRequestItem[]
      isLoading?: boolean
      error?: unknown
    }) =>
      AccessRequestQueue(h, {
        status: input.status,
        onStatusChange: () => undefined,
        requests: input.requests,
        pendingCount: 2,
        archivedCount: 0,
        isLoading: input.isLoading ?? false,
        error: input.error,
        onRetry: () => undefined,
        renderArtifact: (request) => [h.span.class('text-sm font-medium').children(request.artifactTitle)],
        renderPendingActions: () => [Button(h, { size: 'sm', variant: 'outline' }).children('Invite')],
      })
    const table = (input: { data?: PairRow[]; isLoading?: boolean; sorted?: boolean }) =>
      DataTable(h, {
        columns: portColumns,
        data: input.data ?? PAIR_ROWS,
        isLoading: input.isLoading,
        sorting: input.sorted ? [{ id: 'joined', desc: false }] : undefined,
      })
    const content = () => {
      switch (h.props.variant) {
        case 'badges':
          return h.div
            .class('flex gap-2')
            .children(MemberStatusBadge(h, { status: 'active' }).key('a'), MemberStatusBadge(h, { status: 'inactive' }).key('i'))
        case 'queue-pending':
          return queue({ status: 'pending', requests: ACCESS_REQUESTS })
        case 'queue-archived':
          return queue({ status: 'archived', requests: ACCESS_REQUESTS })
        case 'queue-loading':
          return queue({ status: 'pending', requests: [], isLoading: true })
        case 'queue-error':
          return queue({ status: 'pending', requests: [], error: new Error('nope') })
        case 'queue-empty':
          return queue({ status: 'pending', requests: [] })
        case 'table':
          return table({})
        case 'table-sorted':
          return table({ sorted: true })
        case 'table-loading':
          return table({ isLoading: true })
        case 'table-empty':
          return table({ data: [] })
      }
    }
    return h.div.class('w-[760px] p-4').children(content())
  },
})
