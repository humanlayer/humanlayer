import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { opaque } from '../../effect-ui/opaque'
import { BillingSection, BillingSectionProps } from '../billing/billing-section.ui'
import { PromoCodeSection } from '../billing/promo-code-section.ui'
import type { BillingDiscount } from '../billing/types'
import { Button } from '../button.ui'

export const BillingSectionPairDemo = Html.component({
  name: 'BillingSectionPairDemo',
  props: Schema.Struct({ ...BillingSectionProps.fields, withSlots: Schema.optional(Schema.Boolean) }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const { withSlots, ...props } = h.props
    return BillingSection(h, {
      props,
      slots: {
        promoCodeAction: withSlots ? h.p.class('text-sm').children('Promo code slot') : null,
        children: withSlots
          ? h.div
              .class('space-y-2')
              .children(
                h.p.class('text-sm text-muted-foreground').children('Action slots are rendered by app-specific wrappers.'),
                Button(h, { size: 'sm', variant: 'outline' }).disabled(true).children('Placeholder Action'),
              )
          : null,
      },
    })
  },
})

const PromoCodeMessage = UiSchema.TaggedEnum({
  UpdatedCode: { code: Schema.String },
  ClickedApply: {},
})

export const PromoCodeSectionPairDemo = Html.component({
  name: 'PromoCodeSectionPairDemo',
  props: Schema.Struct({
    code: Schema.String,
    isApplying: Schema.Boolean,
    discount: Schema.optional(Schema.NullOr(opaque<BillingDiscount>())),
    errorMessage: Schema.optional(Schema.NullOr(Schema.String)),
    successMessage: Schema.optional(Schema.NullOr(Schema.String)),
    variant: Schema.optional(Schema.Literals(['section', 'compact'])),
  }),
  model: Schema.Struct({ code: Schema.String, applied: Schema.Boolean }),
  message: PromoCodeMessage,
}).make({
  init: ({ props }) => ({ code: props.code, applied: false }),
  update: {
    UpdatedCode: ($, { code }) => $.evolve({ code }),
    ClickedApply: ($) => $.evolve({ applied: true }),
  },
  view: (h, model) =>
    h.div
      .class('w-[28rem] p-4')
      .children(
        PromoCodeSection(h, {
          ...h.props,
          code: model.code,
          successMessage: model.applied ? 'Promotion code submitted.' : h.props.successMessage,
          onCodeChange: (code) => PromoCodeMessage.UpdatedCode({ code }),
          onApply: PromoCodeMessage.ClickedApply(),
        }),
      ),
})
