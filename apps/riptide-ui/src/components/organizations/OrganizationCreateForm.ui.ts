import { Command, Component, UiSchema, Validation } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Checkbox } from '@humanlayer/ui/components/checkbox.ui'
import { Field, FieldError, FieldLabel } from '@humanlayer/ui/components/field.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Separator } from '@humanlayer/ui/components/separator.ui'
import { Textarea } from '@humanlayer/ui/components/textarea.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { normalizeOrganizationDomain } from '@humanlayer/ui/lib/organization-domain'
import { isDefinedError } from '@orpc/client'
import { Effect, Option, Predicate, Schema } from 'effect'
import { Plus } from 'lucide'
import { toast } from 'sonner'

import { mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'
import { navigate, readRouter } from '@/effect-ui/router.ui'
import { browserSwitchOrganization } from '@/hooks/use-browser-auth.ui'
import { getCloudOrigin } from '@/utils/artifact-links'

import { DomainInputRow } from './DomainInputRow.ui'

const NAME_TOO_SHORT = 'Name must be at least 2 characters'
const DOMAIN_TOO_SHORT = 'Domain must be at least 6 characters'
const EULA_REQUIRED = 'You must accept the EULA to create an organization'

// The zod schema's rules, by field. Errors show once a submit was tried (react-hook-form's default `onSubmit` mode,
// which then revalidates on change), and the domain rows follow below because their number changes.
const OrganizationValidation = Validation.make({
	organizationName: {
		required: NAME_TOO_SHORT,
		rules: [
			Validation.Rule.minLength(2, NAME_TOO_SHORT),
			// zod's own message: the schema's `.max(64)` had none.
			Validation.Rule.maxLength(64, 'Too big: expected string to have <=64 characters'),
		],
	},
	inviteEmails: {},
	eulaAccepted: { value: Schema.Boolean, required: EULA_REQUIRED, isEmpty: (accepted) => !accepted },
})

const DomainRow = Schema.Struct({ id: Schema.String, hostname: Schema.String })

export const OrganizationCreateFormMessage = UiSchema.TaggedEnum({
	UpdatedOrganizationName: { value: Schema.String },
	UpdatedInviteEmails: { value: Schema.String },
	ToggledEulaAccepted: { checked: Schema.Boolean },
	ClickedAddDomain: {},
	ChangedDomain: { id: Schema.String, hostname: Schema.String },
	RequestedRemoveDomain: { id: Schema.String },
	SubmittedForm: {},
	ClickedBack: {},
	SucceededCreateOrganization: {},
	FailedCreateOrganization: {},
})

const FAILED_TO_CREATE = 'Failed to create organization'

const messageOf = (error: unknown) => (error instanceof Error ? error.message : '')

const failureTitle = (error: unknown) =>
	isDefinedError(error) ? messageOf(error) || FAILED_TO_CREATE : FAILED_TO_CREATE

// `createMutation.mutate(...)`: the request, then everything its `onSuccess` did (warning toast, org list refresh,
// switching to the new organization, going home). A failure anywhere in it was the mutation's `onError`.
export const CreateOrganization = Command.make(
	'app/organizations/CreateOrganization',
	{
		args: {
			name: Schema.String,
			domains: Schema.Array(Schema.String),
			inviteEmails: Schema.Array(Schema.String),
			eulaAccepted: Schema.Literal(true),
		},
	},
	({ name, domains, inviteEmails, eulaAccepted }) =>
		Effect.gen(function* () {
			const api = readApi().queryClient
			const result = yield* mutate(api.auth.user.organizations.create.mutationOptions(), {
				name,
				domains: [...domains],
				inviteEmails: [...inviteEmails],
				eulaAccepted,
			})
			if (result.failedInvites && result.failedInvites.length > 0) {
				const cloudOrigin = getCloudOrigin()
				const manage = cloudOrigin
					? ` Manage invitations at ${cloudOrigin}/admin/invitations`
					: ' Manage invitations in HumanLayer Cloud.'
				yield* Effect.sync(() =>
					toast.warning(
						`Organization created, but ${result.failedInvites.length} invite(s) failed.${manage}`,
						{ duration: 8000 },
					),
				)
			}
			yield* Effect.tryPromise(() =>
				readQueryClient().invalidateQueries({ queryKey: api.auth.user.organizations.list.key() }),
			)
			yield* browserSwitchOrganization({ organizationId: result.workosOrganizationId })
			// Not awaited, as in React: the form is enabled again while the navigation loads.
			yield* Effect.sync(() => {
				void readRouter().navigate({ to: '/' })
			})
		}).pipe(
			Effect.tapError((error) => Effect.sync(() => toast.error(failureTitle(error)))),
			Effect.match({
				onSuccess: () => OrganizationCreateFormMessage.SucceededCreateOrganization(),
				onFailure: () => OrganizationCreateFormMessage.FailedCreateOrganization(),
			}),
		),
)

const GoToOrganizationSelect = Command.make('app/organizations/GoToOrganizationSelect', {}, () =>
	navigate({ to: '/auth/organizations/select' }).pipe(Effect.as(Component.noop)),
)

const isInvalid = Predicate.isTagged('Invalid')

const domainError = (hostname: string) => (hostname && hostname.length < 6 ? DOMAIN_TOO_SHORT : undefined)

const OrganizationCreateFormDef = Html.component({
	name: 'OrganizationCreateForm',
	props: Schema.Struct({}),
	model: Schema.Struct({
		form: OrganizationValidation.State,
		domains: Schema.Array(DomainRow),
		nextDomainId: Schema.Number,
		// `createMutation.isPending`.
		pending: Schema.Boolean,
	}),
	message: OrganizationCreateFormMessage,
	// The form leaves the page itself.
	events: UiSchema.TaggedEnum({}),
	restore: false,
})

export const OrganizationCreateForm = OrganizationCreateFormDef.make({
	init: () => ({
		form: OrganizationValidation.init({ organizationName: '', inviteEmails: '', eulaAccepted: false }),
		domains: [],
		nextDomainId: 0,
		pending: false,
	}),
	update: {
		UpdatedOrganizationName: ($, { value }) =>
			$.evolve({ form: (form) => OrganizationValidation.change(form, 'organizationName', value) }),
		UpdatedInviteEmails: ($, { value }) =>
			$.evolve({ form: (form) => OrganizationValidation.change(form, 'inviteEmails', value) }),
		ToggledEulaAccepted: ($, { checked }) =>
			$.evolve({ form: (form) => OrganizationValidation.change(form, 'eulaAccepted', checked) }),
		ClickedAddDomain: ($) =>
			$.evolve({
				domains: (domains) => [...domains, { id: `domain-${$.model.nextDomainId}`, hostname: '' }],
				nextDomainId: (next) => next + 1,
			}),
		ChangedDomain: ($, { id, hostname }) =>
			$.evolve({
				domains: (domains) => domains.map((row) => (row.id === id ? { id, hostname } : row)),
			}),
		RequestedRemoveDomain: ($, { id }) =>
			$.evolve({ domains: (domains) => domains.filter((row) => row.id !== id) }),
		SubmittedForm: ($) => {
			const form = OrganizationValidation.submit($.model.form)
			const validated = OrganizationValidation.validate(form)
			const domainsValid = $.model.domains.every((row) => domainError(row.hostname) === undefined)
			if (Option.isNone(validated.value) || !domainsValid || $.model.pending) {
				return $.evolve({ form })
			}
			const { organizationName, inviteEmails, eulaAccepted } = validated.value.value
			if (!eulaAccepted) {
				return $.evolve({ form })
			}
			const domains: string[] = []
			for (const { hostname } of $.model.domains) {
				if (!hostname) {
					continue
				}
				const normalizedHostname = normalizeOrganizationDomain(hostname)
				if (normalizedHostname) {
					domains.push(normalizedHostname)
				}
			}
			const emails = (inviteEmails || '')
				.split(/[\s,]+/)
				.map((email) => email.trim())
				.filter((email) => email.includes('@'))
			return $.evolve({ form, pending: true }).run(
				CreateOrganization.make({ name: organizationName, domains, inviteEmails: emails, eulaAccepted }),
			)
		},
		ClickedBack: ($) => $.run(GoToOrganizationSelect.make({})),
		SucceededCreateOrganization: ($) => $.evolve({ pending: false }),
		FailedCreateOrganization: ($) => $.evolve({ pending: false }),
	},
	view: (h, model) => {
		const { form, domains, pending } = model
		const { fields } = OrganizationValidation.validate(form)
		const nameField = fields.organizationName
		const eulaField = fields.eulaAccepted
		const submitted = form.submitted
		const eulaAccepted = form.values.eulaAccepted

		return h.form
			.class('flex flex-col gap-4')
			.on('submit', OrganizationCreateFormMessage.SubmittedForm(), { preventDefault: true })
			.children(
				Field(h)
					.attr('data-invalid', String(isInvalid(nameField)))
					.children(
						FieldLabel(h).children('Organization Name'),
						Input(h)
							.attr('name', 'organizationName')
							.value(form.values.organizationName)
							.on('input', ({ value }) =>
								OrganizationCreateFormMessage.UpdatedOrganizationName({ value }),
							)
							.attr('placeholder', 'My Organization')
							.disabled(pending),
						isInvalid(nameField) && FieldError(h, { errors: [{ message: nameField.errors[0] }] }),
					),
				Separator(h),
				h.div.class('flex flex-col gap-2').children(
					FieldLabel(h).children('Domains (optional)'),
					domains.map((row) =>
						DomainInputRow(h, {
							key: row.id,
							props: {
								initialValue: '',
								disabled: pending,
								error: submitted ? domainError(row.hostname) : undefined,
							},
							onEmit: {
								ChangedValue: ({ value }) =>
									OrganizationCreateFormMessage.ChangedDomain({ id: row.id, hostname: value }),
								RequestedRemove: () =>
									OrganizationCreateFormMessage.RequestedRemoveDomain({ id: row.id }),
							},
						}),
					),
					Button(h, { type: 'button', variant: 'outline', size: 'sm' })
						.disabled(pending)
						.on('click', OrganizationCreateFormMessage.ClickedAddDomain())
						.children(Icon(h, 'Plus', Plus, { class: 'size-4 mr-2' }), ' Add domain'),
				),
				Separator(h),
				Field(h).children(
					FieldLabel(h).children('Invite Team Members (optional)'),
					Textarea(h)
						.attr('name', 'inviteEmails')
						.value(form.values.inviteEmails)
						.on('input', ({ value }) => OrganizationCreateFormMessage.UpdatedInviteEmails({ value }))
						.attr('placeholder', 'alice@example.com\nbob@example.com')
						.disabled(pending)
						.attr('rows', '3'),
					h.p
						.class('text-xs text-muted-foreground')
						.children('Separate emails with commas, spaces, or new lines'),
					h.p
						.class('text-xs text-muted-foreground')
						.children(
							'Starter is free while your team has three or fewer active members. You can invite up to two teammates now; larger teams can upgrade after setup.',
						),
				),
				Separator(h),
				h.div.class('flex items-center gap-2 py-2').children(
					Checkbox(h, {
						key: 'eula-accepted',
						id: 'eula-accepted',
						checked: eulaAccepted,
						onCheckedChange: (checked) => OrganizationCreateFormMessage.ToggledEulaAccepted({ checked }),
						disabled: pending,
					}),
					Label(h, { class: 'text-sm text-muted-foreground cursor-pointer' })
						.attr('for', 'eula-accepted')
						.children(
							'I agree to the',
							' ',
							h.a
								.attrs({
									href: 'https://humanlayer.dev/legal/eula',
									target: '_blank',
									rel: 'noopener noreferrer',
								})
								.class('underline text-foreground hover:text-primary')
								.children('End User License Agreement'),
						),
				),
				isInvalid(eulaField) && FieldError(h, { errors: [{ message: eulaField.errors[0] }] }),
				h.div.class('grid grid-cols-2 gap-2').children(
					Button(h, { type: 'button', variant: 'secondary' })
						.disabled(pending)
						.on('click', OrganizationCreateFormMessage.ClickedBack())
						.children('Back'),
					Button(h, { type: 'submit' })
						.disabled(pending || !eulaAccepted)
						.children(pending ? 'Creating...' : 'Create'),
				),
			)
	},
})
