import { Command, Component, Subscription, UiSchema, Validation } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	CreatePersonalAccessTokenInputSchema,
	PersonalAccessTokenExpiryDaysSchema,
} from '@humanlayer/riptide-api-contract/api/auth/user/personal-access-tokens'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Field, FieldError, FieldLabel } from '@humanlayer/ui/components/field.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@humanlayer/ui/components/select.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import type { QueryObserverResult } from '@tanstack/react-query'
import { Effect, Option, Predicate, Schema, Stream } from 'effect'
import { Copy, KeyRound, Trash2 } from 'lucide'
import { toast } from 'sonner'

import { apiQueryStream, mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'

import { PersonalAccessTokenRevokeDialog } from './PersonalAccessTokenRevokeDialog.ui'

const EXPIRY_OPTIONS = [7, 14, 30, 60, 90] as const

const DEFAULT_EXPIRY_DAYS = 30

type TokenList = RiptideApiOutputs['auth']['user']['personalAccessTokens']['list']

// The contract's own schema for the name (trimmed, 1 to 100 characters), so a rule and the request agree.
const nameSchema = CreatePersonalAccessTokenInputSchema.shape.name

const nameMessageOf = (name: string) => nameSchema.safeParse(name).error?.issues[0]?.message ?? ''

// react-hook-form's `mode: 'onChange'`: a field shows its result once it was edited.
const TokenValidation = Validation.make(
	{
		name: {
			required: nameMessageOf(''),
			rules: [[(name) => nameSchema.safeParse(name).success, nameMessageOf]],
		},
	},
	{ mode: 'onChange' },
)

const isInvalid = Predicate.isTagged('Invalid')

const RevokeTarget = Schema.Struct({ id: Schema.String, name: Schema.String })

export const PersonalAccessTokensSettingsSectionMessage = UiSchema.TaggedEnum({
	UpdatedName: { value: Schema.String },
	PickedExpiry: { value: Schema.String },
	SubmittedCreateForm: {},
	ClickedCopyToken: {},
	ClickedRevoke: { id: Schema.String, name: Schema.String },
	RequestedCloseRevokeDialog: {},
	ConfirmedRevoke: {},
	ChangedTokens: { tokens: opaque<QueryObserverResult<TokenList>>() },
	SucceededCreateToken: { value: Schema.String },
	FailedCreateToken: {},
	SucceededRevokeToken: {},
	FailedRevokeToken: {},
})

type Message = typeof PersonalAccessTokensSettingsSectionMessage.Type

// `createToken(input)`: onError was `toast.error('Failed to create personal access token')`.
export const CreateToken = Command.make(
	'app/settings/CreatePersonalAccessToken',
	{ args: { name: Schema.String, expiresInDays: Schema.Literals(EXPIRY_OPTIONS) } },
	(input) =>
		Effect.suspend(() =>
			mutate(readApi().queryClient.auth.user.personalAccessTokens.create.mutationOptions(), input),
		).pipe(
			Effect.tapError(() => Effect.sync(() => toast.error('Failed to create personal access token'))),
			Effect.match({
				onSuccess: (result): Message =>
					PersonalAccessTokensSettingsSectionMessage.SucceededCreateToken({ value: result.value }),
				onFailure: (): Message => PersonalAccessTokensSettingsSectionMessage.FailedCreateToken(),
			}),
		),
)

// `revokeToken({ id })`: onError was `toast.error('Failed to revoke personal access token')`.
export const RevokeToken = Command.make(
	'app/settings/RevokePersonalAccessToken',
	{ args: { id: Schema.String } },
	(input) =>
		Effect.suspend(() =>
			mutate(readApi().queryClient.auth.user.personalAccessTokens.revoke.mutationOptions(), input),
		).pipe(
			Effect.tapError(() => Effect.sync(() => toast.error('Failed to revoke personal access token'))),
			Effect.match({
				onSuccess: (): Message => PersonalAccessTokensSettingsSectionMessage.SucceededRevokeToken(),
				onFailure: (): Message => PersonalAccessTokensSettingsSectionMessage.FailedRevokeToken(),
			}),
		),
)

// `invalidateTokens().then(toast.success).catch(toast.error)` after a create or a revoke.
export const RefreshTokens = Command.make(
	'app/settings/RefreshPersonalAccessTokens',
	{ args: { success: Schema.String, failure: Schema.String } },
	({ success, failure }) =>
		Effect.tryPromise(() =>
			readQueryClient().invalidateQueries({
				queryKey: readApi().queryClient.auth.user.personalAccessTokens.list.queryKey(),
			}),
		).pipe(
			Effect.match({
				onSuccess: () => toast.success(success),
				onFailure: () => toast.error(failure),
			}),
			Effect.as(Component.noop),
		),
)

const CopyCreatedToken = Command.make(
	'app/settings/CopyPersonalAccessToken',
	{ args: { value: Schema.String } },
	({ value }) =>
		Effect.tryPromise(() => navigator.clipboard.writeText(value)).pipe(
			Effect.match({
				onSuccess: () => toast.success('Copied to clipboard'),
				onFailure: () => toast.error('Failed to copy token'),
			}),
			Effect.as(Component.noop),
		),
)

const Def = Html.component({
	name: 'PersonalAccessTokensSettingsSection',
	props: Schema.Struct({}),
	model: Schema.Struct({
		form: TokenValidation.State,
		expiresInDays: Schema.Number,
		createdValue: Schema.NullOr(Schema.String),
		revokeTarget: Schema.NullOr(RevokeTarget),
		// `isPending` of the create and the revoke mutations.
		isCreating: Schema.Boolean,
		isRevoking: Schema.Boolean,
		// `useQuery(list)`: `undefined` until the observer has reported, as the hook's first render had no data.
		tokens: Schema.NullOr(opaque<QueryObserverResult<TokenList>>()),
	}),
	message: PersonalAccessTokensSettingsSectionMessage,
	events: UiSchema.TaggedEnum({}),
	restore: false,
})

export const PersonalAccessTokensSettingsSection = Def.make({
	init: () => ({
		form: TokenValidation.init({ name: '' }),
		expiresInDays: DEFAULT_EXPIRY_DAYS,
		createdValue: null,
		revokeTarget: null,
		isCreating: false,
		isRevoking: false,
		tokens: null,
	}),
	update: {
		UpdatedName: ($, { value }) => $.evolve({ form: (form) => TokenValidation.change(form, 'name', value) }),
		PickedExpiry: ($, { value }) => {
			const parsed = PersonalAccessTokenExpiryDaysSchema.safeParse(Number(value))
			return parsed.success ? $.evolve({ expiresInDays: parsed.data }) : $.model
		},
		SubmittedCreateForm: ($) => {
			const form = TokenValidation.submit($.model.form)
			const validated = TokenValidation.validate(form)
			const parsed = CreatePersonalAccessTokenInputSchema.safeParse({
				name: $.model.form.values.name,
				expiresInDays: $.model.expiresInDays,
			})
			if (Option.isNone(validated.value) || !parsed.success || $.model.isCreating) {
				return $.evolve({ form })
			}
			return $.evolve({ form, isCreating: true }).run(CreateToken.make(parsed.data))
		},
		ClickedCopyToken: ($) =>
			$.model.createdValue === null ? $.model : $.run(CopyCreatedToken.make({ value: $.model.createdValue })),
		ClickedRevoke: ($, { id, name }) => $.evolve({ revokeTarget: { id, name } }),
		RequestedCloseRevokeDialog: ($) => $.evolve({ revokeTarget: null }),
		ConfirmedRevoke: ($) =>
			$.model.revokeTarget === null
				? $.model
				: $.evolve({ isRevoking: true }).run(RevokeToken.make({ id: $.model.revokeTarget.id })),
		ChangedTokens: ($, { tokens }) => $.evolve({ tokens }),
		// `form.reset()` also puts the expiry back to its default.
		SucceededCreateToken: ($, { value }) =>
			$.evolve({
				isCreating: false,
				createdValue: value,
				form: TokenValidation.init({ name: '' }),
				expiresInDays: DEFAULT_EXPIRY_DAYS,
			}).run(
				RefreshTokens.make({
					success: 'Personal access token created',
					failure: 'Token created, but the token list could not be refreshed',
				}),
			),
		FailedCreateToken: ($) => $.evolve({ isCreating: false }),
		SucceededRevokeToken: ($) =>
			$.evolve({ isRevoking: false, revokeTarget: null }).run(
				RefreshTokens.make({
					success: 'Personal access token revoked',
					failure: 'Token revoked, but the token list could not be refreshed',
				}),
			),
		FailedRevokeToken: ($) => $.evolve({ isRevoking: false }),
	},
	subscriptions: () => [
		Subscription.make(
			'tokens',
			apiQueryStream((api) =>
				api.queryClient.auth.user.personalAccessTokens.list.queryOptions({ input: {} }),
			).pipe(Stream.map((tokens) => PersonalAccessTokensSettingsSectionMessage.ChangedTokens({ tokens }))),
		),
	],
	view: (h, model) => {
		const { form, expiresInDays, createdValue, revokeTarget, isCreating, isRevoking, tokens } = model
		const { fields, value } = TokenValidation.validate(form)
		const nameField = fields.name
		const isValid =
			Option.isSome(value) &&
			CreatePersonalAccessTokenInputSchema.safeParse({ name: form.values.name, expiresInDays }).success
		const isLoading = tokens === null || tokens.isLoading
		const list = tokens?.data?.tokens ?? []

		const existingTokens = () => {
			if (isLoading) {
				return h.p.class('text-sm text-muted-foreground').children('Loading...')
			}
			if (list.length === 0) {
				return h.p.class('text-sm text-muted-foreground').children('No personal access tokens.')
			}
			return list.map((token) =>
				h.div
					.key(token.id)
					.class('flex items-center gap-4 border bg-muted/30 p-3')
					.children(
						h.div
							.class('min-w-0 flex-1')
							.children(
								h.p.class('text-sm font-medium').children(token.name),
								h.p
									.class('text-xs text-muted-foreground')
									.children(
										token.obfuscatedValue,
										' · Expires',
										' ',
										token.expiresAt ? new Date(token.expiresAt).toLocaleDateString() : 'never',
										token.lastUsedAt
											? ` · Last used ${new Date(token.lastUsedAt).toLocaleDateString()}`
											: '',
									),
							),
						Button(h, { variant: 'destructive', size: 'sm' })
							.disabled(isRevoking)
							.on('click', () =>
								PersonalAccessTokensSettingsSectionMessage.ClickedRevoke({
									id: token.id,
									name: token.name,
								}),
							)
							.children(Icon(h, 'Trash2', Trash2, { class: 'size-3.5' }), 'Revoke'),
					),
			)
		}

		return h.div.class('space-y-8').children(
			h.section.class('space-y-4').children(
				h.div.children(
					h.h3.class('text-sm font-semibold text-foreground').children('Create a personal access token'),
					h.p
						.class('text-sm text-muted-foreground')
						.children('Use a PAT for HumanLayer automation. The secret is shown only once.'),
				),
				h.form
					.class('grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_auto]')
					.on('submit', PersonalAccessTokensSettingsSectionMessage.SubmittedCreateForm(), {
						preventDefault: true,
					})
					.children(
						Field(h)
							.attr('data-invalid', String(isInvalid(nameField)))
							.children(
								FieldLabel(h).attr('for', 'personal-access-token-name').children('Token name'),
								Input(h)
									.attr('name', 'name')
									.value(form.values.name)
									.on('input', ({ value: next }) =>
										PersonalAccessTokensSettingsSectionMessage.UpdatedName({ value: next }),
									)
									.attr('id', 'personal-access-token-name')
									.attr('placeholder', 'GitHub Actions')
									.disabled(isCreating),
								isInvalid(nameField) && FieldError(h, { errors: [{ message: nameField.errors[0] }] }),
							),
						Select(h, {
							props: {
								items: EXPIRY_OPTIONS.map((days) => ({ value: String(days), label: `${days} days` })),
								value: String(expiresInDays),
								disabled: isCreating,
								id: 'personal-access-token-expiry',
							},
							onEmit: {
								RequestedOpen: () => undefined,
								RequestedClose: () => undefined,
								Picked: ({ value: picked }) =>
									PersonalAccessTokensSettingsSectionMessage.PickedExpiry({ value: picked }),
							},
							view: (select) =>
								Field(h).children(
									FieldLabel(h).attr('for', 'personal-access-token-expiry').children('Expiration'),
									SelectContent(h, select, {
										children: EXPIRY_OPTIONS.map((days) =>
											SelectItem(h, select, {
												value: String(days),
												children: [String(days), ' days'],
											}),
										),
									}),
									SelectTrigger(h, select, { class: 'w-full', children: [SelectValue(h, select)] }),
								),
						}),
						Button(h, { type: 'submit', class: 'self-end' })
							.disabled(!isValid || isCreating)
							.children(isCreating ? 'Creating...' : 'Create token'),
					),
			),
			createdValue !== null &&
				h.section.class('space-y-3 border border-warning/50 bg-warning/10 p-4').children(
					h.div
						.class('flex items-center gap-2')
						.children(
							Icon(h, 'KeyRound', KeyRound, { class: 'size-4' }),
							h.h3.class('text-sm font-semibold').children('Copy this token now'),
						),
					h.p
						.class('text-xs text-muted-foreground')
						.children('You will not be able to view it again after leaving this page.'),
					h.div.class('flex gap-2').children(
						h.code
							.class('min-w-0 flex-1 break-all border bg-background p-2 text-xs')
							.children(createdValue),
						Button(h, { variant: 'outline', size: 'icon' })
							.attr('aria-label', 'Copy token')
							.on('click', PersonalAccessTokensSettingsSectionMessage.ClickedCopyToken())
							.children(Icon(h, 'Copy', Copy, { class: 'size-4' })),
					),
				),
			h.section
				.class('space-y-3')
				.children(h.h3.class('text-sm font-semibold').children('Existing tokens'), existingTokens()),
			PersonalAccessTokenRevokeDialog(h, {
				props: { open: revokeTarget !== null, tokenName: revokeTarget?.name ?? '', isPending: isRevoking },
				onEmit: {
					RequestedClose: () => PersonalAccessTokensSettingsSectionMessage.RequestedCloseRevokeDialog(),
					Confirmed: () => PersonalAccessTokensSettingsSectionMessage.ConfirmedRevoke(),
				},
			}),
		)
	},
})
