import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'

// The two actions are the caller's builders, drawn in order inside the admin row.
export const PaymentMethodSection = <Msg, R = never>(
  h: Html.H<Msg>,
  input: {
    readonly hasPaymentMethod: boolean
    readonly isOrgAdmin: boolean
    readonly paymentMethodLabel?: string | null | undefined
    readonly primaryAction?: View.Input<Msg, R> | undefined
    readonly secondaryAction?: View.Input<Msg, R> | undefined
  },
) => {
  const paymentMethodSummary = input.hasPaymentMethod
    ? (input.paymentMethodLabel ?? 'Payment method is on file.')
    : 'No payment method on file.'

  return h.section.class('space-y-3').children(
    h.div.children(
      h.h3.class('text-sm font-medium').children('Payment Method'),
      h.p.class('text-sm text-muted-foreground').children(paymentMethodSummary),
    ),
    input.isOrgAdmin
      ? h.div.class('flex flex-wrap gap-2').children(input.primaryAction, input.secondaryAction)
      : h.p.class('text-sm text-muted-foreground').children('Only organization admins can manage billing actions.'),
  )
}
