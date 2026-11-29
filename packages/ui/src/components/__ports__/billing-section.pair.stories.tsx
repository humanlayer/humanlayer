import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { BillingSection } from '../billing/billing-section'
import { PromoCodeSection } from '../billing/promo-code-section'
import type { BillingDiscount } from '../billing/types'
import { Button } from '../button'
import { BillingSectionPairDemo, PromoCodeSectionPairDemo } from './billing-section.pair.ui'

const meta = { title: 'Ports/BillingSection', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const FIXED_SECONDS = 1_900_000_000
const FIXED_MS = 1_900_000_000_000

const active = {
  rolloutDisplayState: 'billing_enrolled',
  tier: 'pro',
  subscriptionStatus: 'active',
  organizationId: 'org_123',
  stripeCustomerId: 'cus_123',
  subscriptionId: 'sub_123',
  priceId: 'price_pro_monthly',
  currentPeriodEnd: FIXED_SECONDS,
  syncedAt: FIXED_MS,
  activeSeatCount: 5,
  paymentMethod: { brand: 'visa', last4: '4242', expMonth: 4, expYear: 2030 },
  nextInvoice: { amountDue: 12500, currency: 'usd' },
} as const

const starter = {
  rolloutDisplayState: 'billing_enrolled',
  tier: 'starter',
  subscriptionStatus: 'trialing',
  stripeCustomerId: 'cus_starter',
  subscriptionId: null,
  priceId: null,
  currentPeriodEnd: null,
  syncedAt: FIXED_MS,
  activeSeatCount: 2,
  pendingInvitationCount: 1,
  freeCapacity: 3,
} as const

const discount: BillingDiscount = {
  id: 'di_1',
  promotionCodeId: 'promo_1',
  code: 'SAVE20',
  name: 'Launch discount',
  percentOff: 20,
  amountOff: null,
  currency: null,
  duration: 'repeating',
}

export const ReactActive: Story = { render: () => <BillingSection {...active} discount={discount} /> }
export const PortActive: Story = {
  render: () => <Island component={BillingSectionPairDemo} props={{ ...active, discount }} />,
}
export const ReactStarter: Story = { render: () => <BillingSection {...starter} /> }
export const PortStarter: Story = { render: () => <Island component={BillingSectionPairDemo} props={{ ...starter }} /> }
export const ReactDiagnosticsOpen: Story = {
  render: () => <BillingSection {...active} diagnosticsDefaultOpen />,
}
export const PortDiagnosticsOpen: Story = {
  render: () => <Island component={BillingSectionPairDemo} props={{ ...active, diagnosticsDefaultOpen: true }} />,
}
export const ReactBareLinked: Story = {
  render: () => (
    <BillingSection
      rolloutDisplayState="billing_linked"
      tier={null}
      subscriptionStatus="none"
      stripeCustomerId="cus_linked"
      diagnosticsDefaultOpen
    />
  ),
}
export const PortBareLinked: Story = {
  render: () => (
    <Island
      component={BillingSectionPairDemo}
      props={{
        rolloutDisplayState: 'billing_linked',
        tier: null,
        subscriptionStatus: 'none',
        stripeCustomerId: 'cus_linked',
        diagnosticsDefaultOpen: true,
      }}
    />
  ),
}
export const ReactWithSlots: Story = {
  render: () => (
    <BillingSection {...active} promoCodeAction={<p className="text-sm">Promo code slot</p>}>
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">Action slots are rendered by app-specific wrappers.</p>
        <Button size="sm" variant="outline" disabled>
          Placeholder Action
        </Button>
      </div>
    </BillingSection>
  ),
}
export const PortWithSlots: Story = {
  render: () => <Island component={BillingSectionPairDemo} props={{ ...active, withSlots: true }} />,
}

const none = () => undefined
const promo = (props: Partial<React.ComponentProps<typeof PromoCodeSection>>) => (
  <div className="w-[28rem] p-4">
    <PromoCodeSection code="" isApplying={false} onCodeChange={none} onApply={none} {...props} />
  </div>
)

export const ReactPromoEmpty: Story = { render: () => promo({}) }
export const PortPromoEmpty: Story = {
  render: () => <Island component={PromoCodeSectionPairDemo} props={{ code: '', isApplying: false }} />,
}
export const ReactPromoTyped: Story = { render: () => promo({ code: 'SAVE20' }) }
export const PortPromoTyped: Story = {
  render: () => <Island component={PromoCodeSectionPairDemo} props={{ code: 'SAVE20', isApplying: false }} />,
}
export const ReactPromoApplying: Story = { render: () => promo({ code: 'SAVE20', isApplying: true }) }
export const PortPromoApplying: Story = {
  render: () => <Island component={PromoCodeSectionPairDemo} props={{ code: 'SAVE20', isApplying: true }} />,
}
export const ReactPromoError: Story = {
  render: () => promo({ code: 'NOPE', errorMessage: 'That code is not valid.' }),
}
export const PortPromoError: Story = {
  render: () => (
    <Island
      component={PromoCodeSectionPairDemo}
      props={{ code: 'NOPE', isApplying: false, errorMessage: 'That code is not valid.' }}
    />
  ),
}
export const ReactPromoSuccess: Story = { render: () => promo({ successMessage: 'Promotion code applied.' }) }
export const PortPromoSuccess: Story = {
  render: () => (
    <Island
      component={PromoCodeSectionPairDemo}
      props={{ code: '', isApplying: false, successMessage: 'Promotion code applied.' }}
    />
  ),
}
export const ReactPromoCompact: Story = { render: () => promo({ variant: 'compact' }) }
export const PortPromoCompact: Story = {
  render: () => (
    <Island component={PromoCodeSectionPairDemo} props={{ code: '', isApplying: false, variant: 'compact' }} />
  ),
}
export const ReactPromoDiscount: Story = { render: () => promo({ discount }) }
export const PortPromoDiscount: Story = {
  render: () => <Island component={PromoCodeSectionPairDemo} props={{ code: '', isApplying: false, discount }} />,
}
export const ReactPromoDiscountCompact: Story = {
  render: () => promo({ discount: { ...discount, code: null, name: null, percentOff: null, amountOff: 1500, currency: 'usd', duration: 'forever' }, variant: 'compact' }),
}
export const PortPromoDiscountCompact: Story = {
  render: () => (
    <Island
      component={PromoCodeSectionPairDemo}
      props={{
        code: '',
        isApplying: false,
        variant: 'compact',
        discount: { ...discount, code: null, name: null, percentOff: null, amountOff: 1500, currency: 'usd', duration: 'forever' },
      }}
    />
  ),
}
