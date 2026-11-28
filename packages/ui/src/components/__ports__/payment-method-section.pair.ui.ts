import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { cn } from '../../lib/utils'
import { PaymentMethodSection } from '../billing/payment-method-section.ui'
import { buttonVariants } from '../button'

export const PaymentMethodSectionCases = {
  AdminWithPaymentMethod: {
    hasPaymentMethod: true,
    isOrgAdmin: true,
    paymentMethodLabel: 'Visa ending in 4242',
    primaryLabel: 'Manage Billing',
    secondaryLabel: 'Add Payment Method',
  },
  AdminWithoutPaymentMethod: {
    hasPaymentMethod: false,
    isOrgAdmin: true,
    paymentMethodLabel: undefined,
    primaryLabel: 'Add Payment Method',
    secondaryLabel: 'Manage Billing',
  },
  NonAdminReadOnly: {
    hasPaymentMethod: false,
    isOrgAdmin: false,
    paymentMethodLabel: undefined,
    primaryLabel: 'Add Payment Method',
    secondaryLabel: 'Manage Billing',
  },
} as const

export const PaymentMethodSectionPair = Html.component({
  name: 'PaymentMethodSectionPair',
  props: Schema.Struct({
    hasPaymentMethod: Schema.Boolean,
    isOrgAdmin: Schema.Boolean,
    paymentMethodLabel: Schema.optional(Schema.String),
    primaryLabel: Schema.String,
    secondaryLabel: Schema.String,
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    PaymentMethodSection(h, {
      hasPaymentMethod: h.props.hasPaymentMethod,
      isOrgAdmin: h.props.isOrgAdmin,
      paymentMethodLabel: h.props.paymentMethodLabel,
      primaryAction: h.button
        .attrs({ 'data-slot': 'button', type: 'button' })
        .class(cn(buttonVariants({ size: 'sm', variant: 'secondary' })))
        .children(h.props.primaryLabel),
      secondaryAction: h.button
        .attrs({ 'data-slot': 'button', type: 'button' })
        .class(cn(buttonVariants({ size: 'sm', variant: 'secondary' })))
        .children(h.props.secondaryLabel),
    }),
})
