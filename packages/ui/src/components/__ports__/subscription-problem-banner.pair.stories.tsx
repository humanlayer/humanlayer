import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { SubscriptionProblemBanner } from '../billing/banners/subscription-problem-banner'
import { Button } from '../button'
import { SubscriptionProblemBannerPairDemo } from './subscription-problem-banner.pair.ui'

const meta = { title: 'Ports/SubscriptionProblemBanner', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const reactBanner = (isOrgAdmin: boolean, tone: 'warning' | 'destructive', dismissible: boolean) => (
  <SubscriptionProblemBanner
    title="Billing attention needed"
    description="Please review billing details before access is impacted."
    isOrgAdmin={isOrgAdmin}
    tone={tone}
    action={
      <Button size="xs" variant="secondary">
        Update Billing
      </Button>
    }
    onDismiss={dismissible ? () => {} : undefined}
  />
)

const portBanner = (isOrgAdmin: boolean, tone: 'warning' | 'destructive', dismissible: boolean) => (
  <Island component={SubscriptionProblemBannerPairDemo} props={{ isOrgAdmin, tone, dismissible }} />
)

export const ReactWarningAdmin: Story = { render: () => reactBanner(true, 'warning', true) }
export const PortWarningAdmin: Story = { render: () => portBanner(true, 'warning', true) }
export const ReactDestructiveAdmin: Story = { render: () => reactBanner(true, 'destructive', true) }
export const PortDestructiveAdmin: Story = { render: () => portBanner(true, 'destructive', true) }
export const ReactNonAdmin: Story = { render: () => reactBanner(false, 'warning', false) }
export const PortNonAdmin: Story = { render: () => portBanner(false, 'warning', false) }
