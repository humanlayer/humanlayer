import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { PastDueBanner } from '../billing/banners/past-due-banner'
import { TrialEndedBanner } from '../billing/banners/trial-ended-banner'
import { TrialFooterBadge } from '../billing/banners/trial-footer-badge'
import { SubscriptionStatusBadge } from '../billing/subscription-status-badge'
import { Button } from '../button'
import { BillingBadgesPairDemo, BillingBannersPairDemo } from './billing-badges-banners.pair.ui'

const meta = { title: 'Ports/BillingBadgesBanners', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const STATUSES = ['trialing', 'active', 'past_due', 'paused', 'canceled', 'unpaid', 'none'] as const
const DAYS_LEFT = [0, 1, 5, -3, 1.7]

export const ReactBadges: Story = {
  render: () => (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex items-center gap-2">
        {STATUSES.map((status) => (
          <SubscriptionStatusBadge key={status} status={status} />
        ))}
      </div>
      <div className="flex items-center gap-2">
        {DAYS_LEFT.map((daysLeft) => (
          <TrialFooterBadge key={daysLeft} daysLeft={daysLeft} />
        ))}
      </div>
    </div>
  ),
}

export const PortBadges: Story = { render: () => <Island component={BillingBadgesPairDemo} props={{}} /> }

export const ReactBanners: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      <PastDueBanner
        isOrgAdmin
        action={
          <Button size="xs" variant="secondary">
            Update Billing
          </Button>
        }
        onDismiss={() => {}}
      />
      <PastDueBanner isOrgAdmin={false} className="rounded-md" />
      <TrialEndedBanner
        isOrgAdmin
        action={
          <Button size="xs" variant="secondary">
            Set up billing
          </Button>
        }
      />
      <TrialEndedBanner isOrgAdmin={false} onDismiss={() => {}} />
    </div>
  ),
}

export const PortBanners: Story = { render: () => <Island component={BillingBannersPairDemo} props={{}} /> }
