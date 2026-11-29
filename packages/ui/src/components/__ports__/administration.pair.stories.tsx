import type { Meta, StoryObj } from '@storybook/react'
import type { ColumnDef } from '@tanstack/react-table'

import { AccessRequestQueue } from '../../administration/AccessRequestQueue'
import { DataTable } from '../../administration/DataTable'
import { MemberStatusBadge } from '../../administration/members/MemberStatusBadge'
import { Island } from '../../effect-ui/Island'
import { Badge } from '../badge'
import { Button } from '../button'
import {
  ACCESS_REQUESTS,
  AdministrationPairDemo,
  PAIR_ROWS,
  type PairRow,
} from './administration.pair.ui'

const meta = { title: 'Ports/Administration', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const reactColumns: ColumnDef<PairRow>[] = [
  { accessorKey: 'name', header: 'Name' },
  {
    accessorKey: 'role',
    header: 'Role',
    cell: ({ row }) => (
      <Badge variant={row.original.role === 'admin' ? 'default' : 'secondary'}>{row.original.role}</Badge>
    ),
  },
  { accessorKey: 'joined', header: () => <Button variant="ghost">Joined</Button> },
]

function Frame({ children }: { children: React.ReactNode }) {
  return <div className="w-[760px] p-4">{children}</div>
}

function ReactQueue(props: {
  status: 'pending' | 'archived'
  requests?: typeof ACCESS_REQUESTS
  isLoading?: boolean
  error?: unknown
}) {
  return (
    <Frame>
      <AccessRequestQueue
        status={props.status}
        onStatusChange={() => {}}
        requests={props.requests ?? []}
        pendingCount={2}
        archivedCount={0}
        isLoading={props.isLoading ?? false}
        error={props.error}
        onRetry={() => {}}
        renderArtifact={(request) => <span className="text-sm font-medium">{request.artifactTitle}</span>}
        renderPendingActions={() => (
          <Button size="sm" variant="outline">
            Invite
          </Button>
        )}
      />
    </Frame>
  )
}

export const ReactBadges: Story = {
  render: () => (
    <Frame>
      <div className="flex gap-2">
        <MemberStatusBadge status="active" />
        <MemberStatusBadge status="inactive" />
      </div>
    </Frame>
  ),
}
export const PortBadges: Story = { render: () => <Island component={AdministrationPairDemo} props={{ variant: 'badges' }} /> }

export const ReactQueuePending: Story = { render: () => <ReactQueue status="pending" requests={ACCESS_REQUESTS} /> }
export const PortQueuePending: Story = {
  render: () => <Island component={AdministrationPairDemo} props={{ variant: 'queue-pending' }} />,
}
export const ReactQueueArchived: Story = { render: () => <ReactQueue status="archived" requests={ACCESS_REQUESTS} /> }
export const PortQueueArchived: Story = {
  render: () => <Island component={AdministrationPairDemo} props={{ variant: 'queue-archived' }} />,
}
export const ReactQueueLoading: Story = { render: () => <ReactQueue status="pending" isLoading /> }
export const PortQueueLoading: Story = {
  render: () => <Island component={AdministrationPairDemo} props={{ variant: 'queue-loading' }} />,
}
export const ReactQueueError: Story = { render: () => <ReactQueue status="pending" error={new Error('nope')} /> }
export const PortQueueError: Story = {
  render: () => <Island component={AdministrationPairDemo} props={{ variant: 'queue-error' }} />,
}
export const ReactQueueEmpty: Story = { render: () => <ReactQueue status="pending" /> }
export const PortQueueEmpty: Story = {
  render: () => <Island component={AdministrationPairDemo} props={{ variant: 'queue-empty' }} />,
}

export const ReactTable: Story = {
  render: () => (
    <Frame>
      <DataTable columns={reactColumns} data={PAIR_ROWS} />
    </Frame>
  ),
}
export const PortTable: Story = { render: () => <Island component={AdministrationPairDemo} props={{ variant: 'table' }} /> }
export const ReactTableSorted: Story = {
  render: () => (
    <Frame>
      <DataTable columns={reactColumns} data={PAIR_ROWS} sorting={[{ id: 'joined', desc: false }]} />
    </Frame>
  ),
}
export const PortTableSorted: Story = {
  render: () => <Island component={AdministrationPairDemo} props={{ variant: 'table-sorted' }} />,
}
export const ReactTableLoading: Story = {
  render: () => (
    <Frame>
      <DataTable columns={reactColumns} data={PAIR_ROWS} isLoading />
    </Frame>
  ),
}
export const PortTableLoading: Story = {
  render: () => <Island component={AdministrationPairDemo} props={{ variant: 'table-loading' }} />,
}
export const ReactTableEmpty: Story = {
  render: () => (
    <Frame>
      <DataTable columns={reactColumns} data={[]} />
    </Frame>
  ),
}
export const PortTableEmpty: Story = {
  render: () => <Island component={AdministrationPairDemo} props={{ variant: 'table-empty' }} />,
}
