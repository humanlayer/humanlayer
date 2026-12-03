import { UiSchema } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { ChevronsDownUp, ChevronsUpDown } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { opaque } from '../../effect-ui/opaque'
import { Badge } from '../badge.ui'
import { Collapsible, CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from '../collapsible.ui'
import { formatNextInvoice, formatPaymentMethod } from './formatters'
import { SubscriptionStatusBadge } from './subscription-status-badge.ui'
import type {
  BillingDiscount,
  BillingNextInvoice,
  BillingPaymentMethod,
  BillingRolloutDisplayState,
  BillingTier,
} from './types'

export function rolloutDisplayStateLabel(state: BillingRolloutDisplayState): string {
  switch (state) {
    case 'not_linked':
      return 'Not Linked'
    case 'billing_linked':
      return 'Linked (no subscription)'
    case 'billing_enrolled':
      return 'Enrolled'
  }
}

export function rolloutDisplayStateBadgeVariant(
  state: BillingRolloutDisplayState,
): 'default' | 'secondary' | 'outline' {
  switch (state) {
    case 'not_linked':
      return 'outline'
    case 'billing_linked':
      return 'secondary'
    case 'billing_enrolled':
      return 'default'
  }
}

export function tierLabel(tier: BillingTier): string {
  if (tier === 'starter') {
    return 'Starter'
  }

  if (tier === 'enterprise') {
    return 'Enterprise'
  }

  if (tier === 'pro') {
    return 'Pro'
  }

  return 'Unknown'
}

export function timestampToDate(value?: number | null): string {
  if (!value) {
    return '—'
  }

  return new Date(value * 1000).toLocaleDateString()
}

export function timestampToRawPeriodEnd(value?: number | null): string {
  if (!value) {
    return '—'
  }

  return String(value)
}

export function timestampToDatetime(value?: number | null): string {
  if (!value) {
    return '—'
  }

  return new Date(value).toLocaleString()
}

export function discountLabel(discount?: BillingDiscount | null): string {
  if (!discount) {
    return 'No discount'
  }

  if (discount.percentOff != null) {
    return `${discount.percentOff}% off`
  }

  if (discount.amountOff != null) {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: discount.currency ?? 'USD',
    }).format(discount.amountOff / 100)
  }

  return 'Discount applied'
}

export function discountDetail(discount?: BillingDiscount | null): string | null {
  if (!discount) {
    return null
  }

  return discount.name ?? discount.code ?? 'Promotion applied'
}

const nullableString = Schema.optional(Schema.NullOr(Schema.String))
const nullableNumber = Schema.optional(Schema.NullOr(Schema.Number))

export const BillingSectionProps = Schema.Struct({
  organizationId: nullableString,
  rolloutDisplayState: Schema.Literals(['not_linked', 'billing_linked', 'billing_enrolled']),
  tier: Schema.NullOr(Schema.Literals(['starter', 'pro', 'enterprise'])),
  subscriptionStatus: Schema.Literals(['trialing', 'active', 'past_due', 'paused', 'canceled', 'unpaid', 'none']),
  stripeCustomerId: nullableString,
  subscriptionId: nullableString,
  priceId: nullableString,
  currentPeriodEnd: nullableNumber,
  syncedAt: nullableNumber,
  activeSeatCount: nullableNumber,
  pendingInvitationCount: nullableNumber,
  freeCapacity: nullableNumber,
  discount: Schema.optional(Schema.NullOr(opaque<BillingDiscount>())),
  paymentMethod: Schema.optional(Schema.NullOr(opaque<BillingPaymentMethod>())),
  nextInvoice: Schema.optional(Schema.NullOr(opaque<BillingNextInvoice>())),
  diagnosticsDefaultOpen: Schema.optional(Schema.Boolean),
})

const BillingSectionMessage = UiSchema.TaggedEnum({
  ToggledDiagnostics: { open: Schema.Boolean },
})

const missingValue = <Msg>(h: Html.H<Msg>) => h.span.class('text-muted-foreground').children('—')

const InfoRow = <Msg, C extends View.Children<Msg>>(h: Html.H<Msg>, input: { readonly label: string; readonly value: C }) =>
  h.div
    .class('flex items-center justify-between gap-4 py-2 border-b border-border last:border-0')
    .children(
      h.span.class('text-sm text-muted-foreground').children(input.label),
      h.span.class('text-sm font-mono').children(input.value),
    )

const BillingTile = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  input: { readonly label: string; readonly children: C; readonly accent?: boolean },
) =>
  h.div
    .class(
      input.accent === true
        ? 'rounded-md border border-border bg-muted/30 p-3 border-l-2 border-l-primary'
        : 'rounded-md border border-border bg-muted/30 p-3 ',
    )
    .children(
      h.p.class('text-xs text-muted-foreground uppercase tracking-wide font-medium').children(input.label),
      h.div.class('mt-2 text-sm font-medium').children(input.children),
    )

// `promoCodeAction` and `children` are the React props of the same names, drawn as slots; a slot the parent leaves out shows nothing.
export const BillingSection = Html.component({
  name: 'BillingSection',
  props: BillingSectionProps,
  model: Schema.Struct({ diagnosticsOpen: Schema.Boolean }),
  message: BillingSectionMessage,
  slots: ['promoCodeAction', 'children'],
}).make({
  init: ({ props }) => ({ diagnosticsOpen: props.diagnosticsDefaultOpen ?? false }),
  update: {
    ToggledDiagnostics: ($, { open }) => $.evolve({ diagnosticsOpen: open }),
  },
  view: (h, model) => {
    const {
      organizationId,
      rolloutDisplayState,
      tier,
      subscriptionStatus,
      stripeCustomerId,
      subscriptionId,
      priceId,
      currentPeriodEnd,
      syncedAt,
      activeSeatCount,
      pendingInvitationCount,
      freeCapacity,
      discount,
      paymentMethod,
      nextInvoice,
    } = h.props
    const discountSummary = discountLabel(discount)
    const discountDescription = discountDetail(discount)
    const usedFreeCapacity = (activeSeatCount ?? 0) + (pendingInvitationCount ?? 0)
    const diagnosticsOpen = model.diagnosticsOpen

    const seatsValue =
      tier === 'starter' && freeCapacity != null
        ? `${usedFreeCapacity}/${freeCapacity} used`
        : activeSeatCount != null
          ? String(activeSeatCount)
          : missingValue(h)

    const textValue = (value: string | null | undefined) => (value != null ? value : missingValue(h))

    return h.div.class('space-y-6').children(
      h.div
        .class('space-y-2')
        .children(
          h.p.class('text-xs text-muted-foreground uppercase tracking-wide font-medium').children('Billing Status'),
          h.div
            .class('grid gap-3 sm:grid-cols-2 lg:grid-cols-3')
            .children(
              BillingTile(h, {
                label: 'Plan / Status',
                accent: true,
                children: [
                  h.div
                    .class('flex flex-wrap items-center gap-2')
                    .children(
                      tier ? Badge(h, { variant: 'secondary' }).children(tierLabel(tier)) : missingValue(h),
                      SubscriptionStatusBadge(h, { status: subscriptionStatus }),
                    ),
                ],
              }),
              BillingTile(h, { label: 'Period End', children: [timestampToDate(currentPeriodEnd)] }),
              BillingTile(h, { label: 'Next Invoice', children: [formatNextInvoice(nextInvoice)] }),
              BillingTile(h, {
                label: tier === 'starter' ? 'Free Capacity' : 'Active Seats',
                children: [seatsValue],
              }),
              BillingTile(h, { label: 'Payment Method', children: [formatPaymentMethod(paymentMethod)] }),
              BillingTile(h, {
                label: 'Discount',
                children: [
                  h.div
                    .class('space-y-1')
                    .children(
                      h.p.children(discountSummary),
                      discountDescription
                        ? h.p.class('text-xs font-normal text-muted-foreground').children(discountDescription)
                        : null,
                    ),
                ],
              }),
            ),
          tier === 'starter'
            ? h.div
                .class('rounded-md border border-border bg-muted/20 p-3 text-sm text-muted-foreground')
                .children(
                  h.p.class('font-medium text-foreground').children('HumanLayer Starter'),
                  h.p.children('Free while your team has three or fewer active members.'),
                  h.p.children('Teams with four or more active members are billed for every active member.'),
                  pendingInvitationCount != null
                    ? h.p.children(
                        `Current usage includes ${activeSeatCount ?? 0} active member${activeSeatCount === 1 ? '' : 's'} and ${pendingInvitationCount} pending invitation${pendingInvitationCount === 1 ? '' : 's'}.`,
                      )
                    : null,
                )
            : null,
        ),
      h.slots.promoCodeAction,
      Collapsible(h, {
        props: { open: diagnosticsOpen },
        onEmit: { Toggled: ({ open }) => BillingSectionMessage.ToggledDiagnostics({ open }) },
        view: (collapsible) =>
          CollapsibleRoot(collapsible, h.div.class('space-y-2')).children(
            CollapsibleTrigger(
              collapsible,
              h.button
                .attr('type', 'button')
                .class(
                  'flex w-full items-center justify-between rounded-md border border-border bg-muted/20 px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground transition-colors hover:bg-muted/40',
                ),
            ).children(
              h.span.children('Billing Diagnostics'),
              h.span
                .class('flex items-center gap-1 text-[10px] normal-case tracking-normal')
                .children(
                  diagnosticsOpen ? 'Collapse details' : 'Expand details',
                  diagnosticsOpen
                    ? Icon(h, 'ChevronsDownUp', ChevronsDownUp, { class: 'h-3.5 w-3.5' })
                    : Icon(h, 'ChevronsUpDown', ChevronsUpDown, { class: 'h-3.5 w-3.5' }),
                ),
            ),
            CollapsibleContent(collapsible, h.div)?.children(
              diagnosticsOpen
                ? h.div
                    .class('bg-muted/30 rounded-md p-3 space-y-0')
                    .children(
                      InfoRow(h, {
                        label: 'Rollout State',
                        value: [
                          Badge(h, { variant: rolloutDisplayStateBadgeVariant(rolloutDisplayState) }).children(
                            rolloutDisplayStateLabel(rolloutDisplayState),
                          ),
                        ],
                      }),
                      InfoRow(h, { label: 'Organization ID', value: [textValue(organizationId)] }),
                      InfoRow(h, { label: 'Customer ID', value: [textValue(stripeCustomerId)] }),
                      InfoRow(h, { label: 'Subscription ID', value: [textValue(subscriptionId)] }),
                      InfoRow(h, { label: 'Price ID', value: [textValue(priceId)] }),
                      InfoRow(h, { label: 'Period End Raw', value: [timestampToRawPeriodEnd(currentPeriodEnd)] }),
                      InfoRow(h, { label: 'Last Synced', value: [timestampToDatetime(syncedAt)] }),
                    )
                : null,
            ),
          ),
      }),
      h.slots.children,
    )
  },
})
