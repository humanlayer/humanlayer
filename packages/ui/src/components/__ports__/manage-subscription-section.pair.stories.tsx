import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { ManageSubscriptionSection } from '../billing/manage-subscription-section'
import type { SubscriptionStatus } from '../billing/types'
import { Button } from '../button'
import { ManageSubscriptionSectionPairDemo } from './manage-subscription-section.pair.ui'

const meta = { title: 'Ports/ManageSubscriptionSection', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const reactSection = (subscriptionStatus: SubscriptionStatus, starter: boolean) => (
  <div className="w-[520px] rounded border border-border p-4 bg-card">
    <ManageSubscriptionSection subscriptionStatus={subscriptionStatus} tier={starter ? 'starter' : null}>
      <Button size="sm" variant="secondary">
        Open Portal
      </Button>
      <Button size="sm" variant="outline">
        Contact support
      </Button>
    </ManageSubscriptionSection>
  </div>
)

const portSection = (subscriptionStatus: SubscriptionStatus, starter: boolean) => (
  <Island component={ManageSubscriptionSectionPairDemo} props={{ subscriptionStatus, starter }} />
)

export const ReactActive: Story = { render: () => reactSection('active', false) }
export const PortActive: Story = { render: () => portSection('active', false) }
export const ReactStarter: Story = { render: () => reactSection('active', true) }
export const PortStarter: Story = { render: () => portSection('active', true) }
export const ReactPastDue: Story = { render: () => reactSection('past_due', false) }
export const PortPastDue: Story = { render: () => portSection('past_due', false) }
