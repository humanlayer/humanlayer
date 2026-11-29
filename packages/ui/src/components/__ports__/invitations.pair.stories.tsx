import type { Meta, StoryObj } from '@storybook/react'

import { InvitationForm } from '../../administration/InvitationForm'
import { InvitationsTable } from '../../administration/InvitationsTable'
import { InvitationsTable as InvitationsTablePort } from '../../administration/InvitationsTable.ui'
import type { OrganizationInvitation } from '../../administration/member'
import { Island } from '../../effect-ui/Island'
import { LegacyInvitationForm } from './invitation-form.legacy'

const meta = { title: 'Ports/Invitations', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const INVITATIONS: OrganizationInvitation[] = [
  {
    id: 'inv-1',
    email: 'ada@example.com',
    state: 'pending',
    createdAt: '2026-01-10T09:00:00.000Z',
    expiresAt: '2026-01-20T09:00:00.000Z',
  },
  {
    id: 'inv-2',
    email: 'grace@example.com',
    state: 'accepted',
    createdAt: '2025-12-01T09:00:00.000Z',
    expiresAt: '2026-01-05T09:00:00.000Z',
  },
  { id: 'inv-3', email: 'linus@example.com', state: 'revoked', createdAt: '2026-01-14T11:30:00.000Z' },
  {
    id: 'inv-4',
    email: 'barbara@example.com',
    state: 'pending',
    createdAt: '2025-12-20T09:00:00.000Z',
    expiresAt: '2026-01-02T09:00:00.000Z',
  },
]

function FormFrame({ children }: { children: React.ReactNode }) {
  return <div className="w-[440px] p-4">{children}</div>
}

function TableFrame({ children }: { children: React.ReactNode }) {
  return <div className="w-[880px] p-4">{children}</div>
}

interface FormVariant {
  defaultEmail?: string
  isPending?: boolean
  errorMessage?: string | null
  upgradeRequiredMessage?: string | null
  isUpgradePending?: boolean
}

function ReactForm(props: FormVariant) {
  return (
    <FormFrame>
      <LegacyInvitationForm
        isPending={props.isPending ?? false}
        defaultEmail={props.defaultEmail}
        errorMessage={props.errorMessage}
        upgradeRequiredMessage={props.upgradeRequiredMessage}
        isUpgradePending={props.isUpgradePending}
        onUpgrade={noop}
        onSubmit={noop}
      />
    </FormFrame>
  )
}

function PortForm(props: FormVariant) {
  return (
    <FormFrame>
      <InvitationForm
        isPending={props.isPending ?? false}
        defaultEmail={props.defaultEmail}
        errorMessage={props.errorMessage}
        upgradeRequiredMessage={props.upgradeRequiredMessage}
        isUpgradePending={props.isUpgradePending}
        onUpgrade={noop}
        onSubmit={noop}
      />
    </FormFrame>
  )
}

export const ReactFormDefault: Story = { render: () => <ReactForm /> }
export const PortFormDefault: Story = { render: () => <PortForm /> }
export const ReactFormEmail: Story = { render: () => <ReactForm defaultEmail="ada@example.com" /> }
export const PortFormEmail: Story = { render: () => <PortForm defaultEmail="ada@example.com" /> }
export const ReactFormPending: Story = { render: () => <ReactForm isPending /> }
export const PortFormPending: Story = { render: () => <PortForm isPending /> }
export const ReactFormError: Story = { render: () => <ReactForm errorMessage="That person is already a member." /> }
export const PortFormError: Story = { render: () => <PortForm errorMessage="That person is already a member." /> }
export const ReactFormUpgrade: Story = {
  render: () => <ReactForm upgradeRequiredMessage="Inviting more users needs the Pro plan." />,
}
export const PortFormUpgrade: Story = {
  render: () => <PortForm upgradeRequiredMessage="Inviting more users needs the Pro plan." />,
}
export const ReactFormUpgradePending: Story = {
  render: () => <ReactForm upgradeRequiredMessage="Inviting more users needs the Pro plan." isUpgradePending />,
}
export const PortFormUpgradePending: Story = {
  render: () => <PortForm upgradeRequiredMessage="Inviting more users needs the Pro plan." isUpgradePending />,
}

interface TableVariant {
  invitations?: OrganizationInvitation[]
  isLoading?: boolean
  error?: unknown
  isRevokePending?: boolean
}

function ReactTable(props: TableVariant) {
  return (
    <TableFrame>
      <InvitationsTable
        invitations={props.invitations ?? INVITATIONS}
        isLoading={props.isLoading ?? false}
        error={props.error}
        isRevokePending={props.isRevokePending ?? false}
        onRetry={noop}
        onRevoke={noop}
        onOpenInviteDialog={noop}
      />
    </TableFrame>
  )
}

function PortTable(props: TableVariant) {
  return (
    <TableFrame>
      <Island
        component={InvitationsTablePort}
        props={{
          invitations: props.invitations ?? INVITATIONS,
          isLoading: props.isLoading ?? false,
          error: props.error,
          isRevokePending: props.isRevokePending ?? false,
        }}
        islandKey="invitations-table"
      />
    </TableFrame>
  )
}

export const ReactTableRows: Story = { render: () => <ReactTable /> }
export const PortTableRows: Story = { render: () => <PortTable /> }
export const ReactTableRevokePending: Story = { render: () => <ReactTable isRevokePending /> }
export const PortTableRevokePending: Story = { render: () => <PortTable isRevokePending /> }
export const ReactTableLoading: Story = { render: () => <ReactTable isLoading /> }
export const PortTableLoading: Story = { render: () => <PortTable isLoading /> }
export const ReactTableEmpty: Story = { render: () => <ReactTable invitations={[]} /> }
export const PortTableEmpty: Story = { render: () => <PortTable invitations={[]} /> }
export const ReactTableError: Story = { render: () => <ReactTable error={new Error('nope')} /> }
export const PortTableError: Story = { render: () => <PortTable error={new Error('nope')} /> }
