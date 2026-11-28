import type { Meta, StoryObj } from '@storybook/react-vite'
import { Island } from '../../effect-ui/Island'
import { Button } from '../button'
import { PaymentMethodSection } from '../billing/payment-method-section'
import { PaymentMethodSectionCases, PaymentMethodSectionPair } from './payment-method-section.pair.ui'

const meta = {
  title: 'Ports/PaymentMethodSection',
  parameters: { layout: 'centered' },
  decorators: [
    (Story) => (
      <div className="w-[520px] rounded border border-border p-4 bg-card">
        <Story />
      </div>
    ),
  ],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

const react = (key: keyof typeof PaymentMethodSectionCases): Story => {
  const c = PaymentMethodSectionCases[key]
  return {
    render: () => (
      <PaymentMethodSection
        hasPaymentMethod={c.hasPaymentMethod}
        isOrgAdmin={c.isOrgAdmin}
        paymentMethodLabel={c.paymentMethodLabel}
        primaryAction={
          <Button size="sm" variant="secondary">
            {c.primaryLabel}
          </Button>
        }
        secondaryAction={
          <Button size="sm" variant="secondary">
            {c.secondaryLabel}
          </Button>
        }
      />
    ),
  }
}

const port = (key: keyof typeof PaymentMethodSectionCases): Story => ({
  render: () => <Island component={PaymentMethodSectionPair} props={PaymentMethodSectionCases[key]} />,
})

export const ReactAdminWithPaymentMethod = react('AdminWithPaymentMethod')
export const PortAdminWithPaymentMethod = port('AdminWithPaymentMethod')
export const ReactAdminWithoutPaymentMethod = react('AdminWithoutPaymentMethod')
export const PortAdminWithoutPaymentMethod = port('AdminWithoutPaymentMethod')
export const ReactNonAdminReadOnly = react('NonAdminReadOnly')
export const PortNonAdminReadOnly = port('NonAdminReadOnly')
