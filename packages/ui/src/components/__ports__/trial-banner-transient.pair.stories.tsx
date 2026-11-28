import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { TrialBannerTransient } from '../billing/banners/trial-banner-transient'
import { Button } from '../button'
import { TrialBannerTransientPairDemo } from './trial-banner-transient.pair.ui'

const meta = { title: 'Ports/TrialBannerTransient', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const reactBanner = (isOrgAdmin: boolean, daysLeft: number, dismissible: boolean) => (
  <TrialBannerTransient
    daysLeft={daysLeft}
    isOrgAdmin={isOrgAdmin}
    action={
      <Button size="xs" variant="secondary">
        Add Payment Method
      </Button>
    }
    onDismiss={dismissible ? () => {} : undefined}
  />
)

const portBanner = (isOrgAdmin: boolean, daysLeft: number, dismissible: boolean) => (
  <Island component={TrialBannerTransientPairDemo} props={{ isOrgAdmin, daysLeft, dismissible }} />
)

export const ReactAdmin: Story = { render: () => reactBanner(true, 9, true) }
export const PortAdmin: Story = { render: () => portBanner(true, 9, true) }
export const ReactOneDay: Story = { render: () => reactBanner(true, 1, false) }
export const PortOneDay: Story = { render: () => portBanner(true, 1, false) }
export const ReactNonAdmin: Story = { render: () => reactBanner(false, 9, true) }
export const PortNonAdmin: Story = { render: () => portBanner(false, 9, true) }
