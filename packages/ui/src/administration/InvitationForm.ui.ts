import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { CreateAdminInvitationInputSchema } from '@humanlayer/riptide-api-contract/api/auth/admin/invitations-create'
import { Schema } from 'effect'

import { Button } from '../components/button.ui'
import { Field, FieldDescription, FieldError, FieldLabel } from '../components/field.ui'
import { Input } from '../components/input.ui'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/select.ui'

const RoleSlug = Schema.Literals(['admin', 'member'])

export const InvitationFormProps = Schema.Struct({
  // Read once, for the first email: a seed, as React's `useState(defaultEmail ?? '')` was.
  defaultEmail: Schema.optional(Schema.String),
  isPending: Schema.Boolean,
  errorMessage: Schema.optional(Schema.NullOr(Schema.String)),
  upgradeRequiredMessage: Schema.optional(Schema.NullOr(Schema.String)),
  isUpgradePending: Schema.optional(Schema.Boolean),
  // React showed the upgrade button only when it had an `onUpgrade` callback.
  canUpgrade: Schema.optional(Schema.Boolean),
})

export const InvitationFormEvents = UiSchema.TaggedEnum({
  // The input the contract's schema parsed: `onSubmit(result.data)`.
  Submitted: { email: Schema.String, roleSlug: RoleSlug, expiresInDays: Schema.Number },
  RequestedUpgrade: {},
})

const InvitationFormMessage = UiSchema.TaggedEnum({
  UpdatedEmail: { value: Schema.String },
  PickedRole: { value: Schema.String },
  UpdatedExpiresInDays: { value: Schema.String },
  SubmittedForm: {},
  ClickedUpgrade: {},
})

const ROLE_ITEMS = [
  { value: 'member', label: 'Member' },
  { value: 'admin', label: 'Admin' },
]

// A key the browser did not take as a role is ignored, as React's cast would have stored it unchecked.
const isRoleSlug = (value: string): value is typeof RoleSlug.Type => value === 'admin' || value === 'member'

// The invite form: email, role and expiry validated against the contract's schema on submit.
// Draw it as `InvitationForm(h, { props: {...}, onEmit: { Submitted: (input) => msg, RequestedUpgrade: () => msg } })`.
export const InvitationForm = Html.component({
  name: 'InvitationForm',
  props: InvitationFormProps,
  model: Schema.Struct({
    email: Schema.String,
    roleSlug: RoleSlug,
    expiresInDays: Schema.Number,
    validationErrors: Schema.Record(Schema.String, Schema.String),
  }),
  message: InvitationFormMessage,
  events: InvitationFormEvents,
  restore: false,
}).make({
  init: ({ props }) => ({
    email: props.defaultEmail ?? '',
    roleSlug: 'member' as const,
    expiresInDays: 7,
    validationErrors: {},
  }),
  update: {
    UpdatedEmail: ($, { value }) => $.evolve({ email: value }),
    PickedRole: ($, { value }) => (isRoleSlug(value) ? $.evolve({ roleSlug: value }) : $.model),
    UpdatedExpiresInDays: ($, { value }) => $.evolve({ expiresInDays: Number(value) }),
    SubmittedForm: ($) => {
      const { email, roleSlug, expiresInDays } = $.model
      const result = CreateAdminInvitationInputSchema.safeParse({ email, roleSlug, expiresInDays })
      if (!result.success) {
        return $.evolve({
          validationErrors: Object.fromEntries(
            result.error.issues.map((issue) => [String(issue.path[0] ?? 'form'), issue.message]),
          ),
        })
      }
      return $.evolve({ validationErrors: {} }).emit(InvitationFormEvents.Submitted(result.data))
    },
    ClickedUpgrade: ($) => $.emit(InvitationFormEvents.RequestedUpgrade()),
  },
  view: (h, model) => {
    const { isPending, errorMessage, upgradeRequiredMessage, isUpgradePending = false, canUpgrade = false } = h.props
    const emailError = model.validationErrors.email
    const expiryError = model.validationErrors.expiresInDays

    return h.form
      .class('space-y-4')
      .on('submit', InvitationFormMessage.SubmittedForm(), { preventDefault: true })
      .children(
        upgradeRequiredMessage
          ? h.div
              .class('border border-border bg-muted/40 p-3 text-sm')
              .children(
                h.p.class('font-medium text-foreground').children('Pro upgrade required'),
                h.p.class('mt-1 text-muted-foreground').children(upgradeRequiredMessage),
                canUpgrade
                  ? Button(h, { type: 'button', variant: 'outline', class: 'mt-3' })
                      .disabled(isUpgradePending)
                      .on('click', InvitationFormMessage.ClickedUpgrade())
                      .children(isUpgradePending ? 'Opening Checkout...' : 'Upgrade to Pro')
                  : null,
              )
          : null,
        errorMessage ? h.p.class('text-sm text-destructive').attr('role', 'alert').children(errorMessage) : null,
        Field(h)
          .attr('data-invalid', String(Boolean(emailError)))
          .children(
            FieldLabel(h).attr('for', 'invitation-email').children('Email'),
            Input(h, { type: 'email' })
              .attrs({
                id: 'invitation-email',
                name: 'email',
                'aria-invalid': String(Boolean(emailError)),
                placeholder: 'user@example.com',
                autocomplete: 'email',
              })
              .value(model.email)
              .on('input', ({ value }) => InvitationFormMessage.UpdatedEmail({ value })),
            emailError ? FieldError(h, { children: [emailError] }) : null,
          ),
        Select(h, {
          props: { items: ROLE_ITEMS, value: model.roleSlug, id: 'invitation-role', placeholder: 'Select a role' },
          onEmit: {
            RequestedOpen: () => undefined,
            RequestedClose: () => undefined,
            Picked: ({ value }) => InvitationFormMessage.PickedRole({ value }),
          },
          view: (select) =>
            Field(h).children(
              FieldLabel(h).attr('for', 'invitation-role').children('Role'),
              // `Field` makes its direct children `w-full`: a fixed-position popup would take the viewport's width.
              SelectContent(h, select, {
                children: ROLE_ITEMS.map((item) =>
                  SelectItem(h, select, { value: item.value, children: [item.label] }),
                ),
              }).class('!w-auto'),
              SelectTrigger(h, select, { children: [SelectValue(h, select)] }),
              FieldDescription(h).children('The role this user will have in the organization'),
            ),
        }),
        Field(h)
          .attr('data-invalid', String(Boolean(expiryError)))
          .children(
            FieldLabel(h).attr('for', 'invitation-expiry').children('Expires in (days)'),
            Input(h, { type: 'number' })
              .attrs({
                id: 'invitation-expiry',
                name: 'expiresInDays',
                min: '1',
                max: '30',
                'aria-invalid': String(Boolean(expiryError)),
              })
              .value(String(model.expiresInDays))
              .on('input', ({ value }) => InvitationFormMessage.UpdatedExpiresInDays({ value })),
            FieldDescription(h).children('How many days until the invitation expires'),
            expiryError ? FieldError(h, { children: [expiryError] }) : null,
          ),
        Button(h, { type: 'submit', class: 'w-full' })
          .disabled(isPending)
          .children(isPending ? 'Sending...' : 'Send Invitation'),
      )
  },
})
