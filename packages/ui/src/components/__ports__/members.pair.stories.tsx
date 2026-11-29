import type { Meta, StoryObj } from '@storybook/react'

import { DataTable } from '../../administration/DataTable'
import {
  MemberDetailsInformation,
  MemberDetailsProfile,
  MemberLifecycleActions,
} from '../../administration/members/MemberDetailsSections'
import { MemberLifecycleConfirmationDialog } from '../../administration/members/MemberLifecycleConfirmationDialog'
import { createOrganizationMemberColumns } from '../../administration/members/organization-member-columns'
import { Island } from '../../effect-ui/Island'
import { MEMBER_ADA, MEMBER_GRACE, MEMBER_ROWS, MembersPairDemo } from './members.pair.ui'

const meta = { title: 'Ports/Members', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

function Frame({ children }: { children: React.ReactNode }) {
  return <div className="w-[760px] p-4">{children}</div>
}

const noop = () => {}

const columns = (metrics: boolean) =>
  createOrganizationMemberColumns({
    onSelect: noop,
    onChangeRole: noop,
    onReactivate: noop,
    onRequestLifecycleAction: noop,
    rolePending: false,
    reactivatePending: false,
    deactivatePending: false,
    removePending: false,
    metricsAdvanced: metrics ? { onToggle: noop, pending: false } : undefined,
  })

export const ReactProfileActive: Story = {
  render: () => (
    <Frame>
      <div className="space-y-4">
        <MemberDetailsProfile user={MEMBER_ADA} />
      </div>
    </Frame>
  ),
}
export const PortProfileActive: Story = {
  render: () => <Island component={MembersPairDemo} props={{ variant: 'profile-active' }} />,
}
export const ReactProfileInactive: Story = {
  render: () => (
    <Frame>
      <div className="space-y-4">
        <MemberDetailsProfile user={MEMBER_GRACE} />
      </div>
    </Frame>
  ),
}
export const PortProfileInactive: Story = {
  render: () => <Island component={MembersPairDemo} props={{ variant: 'profile-inactive' }} />,
}

const information = (statsLoading: boolean) => (
  <Frame>
    <MemberDetailsInformation
      user={MEMBER_ADA}
      statsLoading={statsLoading}
      sessions={12}
      comments={34}
      activeWeeks={5}
      rolePending={false}
      onChangeRole={noop}
    />
  </Frame>
)
export const ReactInformation: Story = { render: () => information(false) }
export const PortInformation: Story = {
  render: () => <Island component={MembersPairDemo} props={{ variant: 'information' }} />,
}
export const ReactInformationLoading: Story = { render: () => information(true) }
export const PortInformationLoading: Story = {
  render: () => <Island component={MembersPairDemo} props={{ variant: 'information-loading' }} />,
}

const actionsFor = (inactive: boolean) => (
  <Frame>
    <MemberLifecycleActions
      inactive={inactive}
      reactivatePending={false}
      deactivatePending={false}
      removePending={false}
      onReactivate={noop}
      onDeactivate={noop}
      onRemove={noop}
    />
  </Frame>
)
export const ReactActionsActive: Story = { render: () => actionsFor(false) }
export const PortActionsActive: Story = {
  render: () => <Island component={MembersPairDemo} props={{ variant: 'actions-active' }} />,
}
export const ReactActionsInactive: Story = { render: () => actionsFor(true) }
export const PortActionsInactive: Story = {
  render: () => <Island component={MembersPairDemo} props={{ variant: 'actions-inactive' }} />,
}

const dialogFor = (action: 'deactivate' | 'remove') => (
  <Frame>
    <MemberLifecycleConfirmationDialog
      action={action}
      email={MEMBER_ADA.email}
      open
      pending={false}
      onOpenChange={noop}
      onConfirm={noop}
    />
  </Frame>
)
export const ReactDialogDeactivate: Story = { render: () => dialogFor('deactivate') }
export const PortDialogDeactivate: Story = {
  render: () => <Island component={MembersPairDemo} props={{ variant: 'dialog-deactivate' }} />,
}
export const ReactDialogRemove: Story = { render: () => dialogFor('remove') }
export const PortDialogRemove: Story = {
  render: () => <Island component={MembersPairDemo} props={{ variant: 'dialog-remove' }} />,
}

export const ReactTable: Story = {
  render: () => (
    <Frame>
      <DataTable columns={columns(false)} data={MEMBER_ROWS} />
    </Frame>
  ),
}
export const PortTable: Story = { render: () => <Island component={MembersPairDemo} props={{ variant: 'table' }} /> }
export const ReactTableMetrics: Story = {
  render: () => (
    <Frame>
      <DataTable columns={columns(true)} data={MEMBER_ROWS} />
    </Frame>
  ),
}
export const PortTableMetrics: Story = {
  render: () => <Island component={MembersPairDemo} props={{ variant: 'table-metrics' }} />,
}
