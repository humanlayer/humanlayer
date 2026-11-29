import type { Html } from '@effect/ui/html'

import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '../input-group.ui'
import { formatDiscountValue, formatDuration } from './promo-code-section'
import type { BillingDiscount } from './types'

// `onCodeChange` and `onApply` are the React props of the same names, as messages.
export interface PromoCodeSectionInput<Msg> {
  readonly code: string
  readonly isApplying: boolean
  readonly discount?: BillingDiscount | null | undefined
  readonly errorMessage?: string | null | undefined
  readonly successMessage?: string | null | undefined
  readonly variant?: 'section' | 'compact' | undefined
  readonly onCodeChange: (code: string) => Msg
  readonly onApply: Msg
}

export const PromoCodeSection = <Msg>(h: Html.H<Msg>, input: PromoCodeSectionInput<Msg>) => {
  const { code, isApplying, discount, errorMessage, successMessage, variant = 'section', onCodeChange, onApply } = input
  const canApply = code.trim().length > 0 && !isApplying
  const isCompact = variant === 'compact'

  if (discount) {
    const label = discount.name ?? discount.code ?? 'Promotion applied'
    const codeLabel = discount.code ? `Code ${discount.code}` : 'Promotion code unavailable'

    if (isCompact) {
      return h.div
        .class('w-full min-w-64 rounded-md border border-border bg-muted/30 px-3 py-2')
        .children(
          h.div
            .class('flex items-center justify-between gap-4')
            .children(
              h.span.class('text-sm font-medium').children(label),
              h.span.class('text-xs font-mono').children(formatDiscountValue(discount)),
            ),
          h.div
            .class('flex items-center justify-between gap-4 text-xs text-muted-foreground')
            .children(h.span.children(codeLabel), h.span.children(formatDuration(discount.duration))),
        )
    }

    return h.div
      .class('space-y-2')
      .children(
        h.div
          .class('space-y-1')
          .children(
            h.p
              .class('text-xs text-muted-foreground uppercase tracking-wide font-medium')
              .children('Promotion Code'),
            h.p.class('text-sm text-muted-foreground').children('A discount is already applied to your current subscription.'),
          ),
        h.div
          .class('bg-muted/30 rounded-md border border-border p-3 space-y-1')
          .children(
            h.div
              .class('flex items-center justify-between gap-4')
              .children(
                h.span.class('text-sm font-medium').children(label),
                h.span.class('text-sm font-mono').children(formatDiscountValue(discount)),
              ),
            h.div
              .class('flex items-center justify-between gap-4 text-xs text-muted-foreground')
              .children(h.span.children(codeLabel), h.span.children(formatDuration(discount.duration))),
          ),
      )
  }

  return h.div
    .class(isCompact ? 'space-y-1' : 'space-y-2')
    .children(
      isCompact
        ? null
        : h.div
            .class('space-y-1')
            .children(
              h.p
                .class('text-xs text-muted-foreground uppercase tracking-wide font-medium')
                .children('Promotion Code'),
              h.p
                .class('text-sm text-muted-foreground')
                .children('Apply a promotion code to your current subscription. Codes are applied immediately through Stripe.'),
            ),
      InputGroup(h, { class: isCompact ? 'w-full min-w-64' : 'w-full' }).children(
        InputGroupInput(h, { type: 'text' })
          .attrs({
            placeholder: 'Enter promo code',
            'aria-invalid': String(!!errorMessage),
            'aria-label': 'Promotion code',
          })
          .value(code)
          .disabled(isApplying)
          .on('input', ({ value }) => onCodeChange(value))
          .on('keydown', ({ key }) => (key === 'Enter' && canApply ? onApply : undefined)),
        InputGroupAddon(h, { align: 'inline-end' }).children(
          InputGroupButton(h, { size: 'sm' })
            .disabled(!canApply)
            .on('click', onApply)
            .children(isApplying ? 'Applying...' : 'Apply'),
        ),
      ),
      errorMessage ? h.p.class('text-xs text-destructive').children(errorMessage) : null,
      successMessage ? h.p.class('text-xs text-muted-foreground').children(successMessage) : null,
    )
}
