import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { InvitationForm as InvitationFormPresentation } from '@humanlayer/ui/administration/InvitationForm.ui'
import { isDefinedError } from '@orpc/client'
import * as Sentry from '@sentry/react'
import { Effect, Schema } from 'effect'
import { toast } from 'sonner'

import { mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'

const RoleSlug = Schema.Literals(['admin', 'member'])

export const InvitationFormProps = Schema.Struct({ defaultEmail: Schema.optional(Schema.String) })

// `onSubmitted()`: the invitation went out and the lists were refreshed.
export const InvitationFormEvents = UiSchema.TaggedEnum({ Submitted: {} })

const InvitationFormMessage = UiSchema.TaggedEnum({
	SubmittedForm: { email: Schema.String, roleSlug: RoleSlug, expiresInDays: Schema.Number },
	RequestedUpgrade: {},
	SucceededCreate: {},
	FailedCreate: { errorMessage: Schema.String },
	FailedCreateUpgradeRequired: { upgradeRequiredMessage: Schema.String },
	FinishedStartUpgrade: {},
})

// `refreshRequestQueue`.
const refreshRequestQueue = () => {
	const { queryClient: api } = readApi()
	const cache = readQueryClient()
	return Promise.all([
		cache.invalidateQueries({ queryKey: api.auth.admin.accessRequests.list.key() }),
		cache.invalidateQueries({ queryKey: api.auth.admin.accessRequests.unreadCount.key() }),
	])
}

// `create.mutate(input)`.
const CreateInvitation = Command.make(
	'cloud/invitation-form/CreateInvitation',
	{ args: { email: Schema.String, roleSlug: RoleSlug, expiresInDays: Schema.Number } },
	(input) =>
		Effect.suspend(() => {
			const { queryClient: api } = readApi()
			const cache = readQueryClient()
			return mutate(
				api.auth.admin.invitations.create.mutationOptions({
					onSuccess: async () => {
						toast.success('Invitation sent!')
						await Promise.all([
							cache.invalidateQueries({ queryKey: api.auth.admin.invitations.list.key() }),
							refreshRequestQueue(),
						])
					},
					onError: async (error) => {
						if (isDefinedError(error) && error.code === 'UPGRADE_REQUIRED') {
							return
						}
						if (
							isDefinedError(error) &&
							(error.code === 'ALREADY_INVITED' || error.code === 'ALREADY_A_MEMBER')
						) {
							await refreshRequestQueue()
							return
						}
						Sentry.captureException(error, { tags: { action: 'create_invitation' } })
					},
				}),
				input,
			)
		}).pipe(
			Effect.match({
				onSuccess: () => InvitationFormMessage.SucceededCreate(),
				onFailure: (error) => {
					if (isDefinedError(error) && error.code === 'UPGRADE_REQUIRED') {
						return InvitationFormMessage.FailedCreateUpgradeRequired({
							upgradeRequiredMessage: error.data.message,
						})
					}
					if (
						isDefinedError(error) &&
						(error.code === 'ALREADY_INVITED' || error.code === 'ALREADY_A_MEMBER')
					) {
						return InvitationFormMessage.FailedCreate({ errorMessage: error.data.message })
					}
					return InvitationFormMessage.FailedCreate({
						errorMessage: error.message || 'Failed to send invitation',
					})
				},
			}),
		),
)

// `startUpgrade.mutate({ checkoutAttemptId, client: 'cloud' })`.
const StartUpgrade = Command.make('cloud/invitation-form/StartUpgrade', {}, () =>
	Effect.suspend(() =>
		mutate(
			readApi().queryClient.billing.startUpgrade.mutationOptions({
				onSuccess: (result) => window.open(result.url, '_blank', 'noopener,noreferrer'),
				onError: (error) => {
					Sentry.captureException(error)
					toast.error('Unable to start upgrade checkout')
				},
			}),
			{ checkoutAttemptId: crypto.randomUUID(), client: 'cloud' },
		),
	).pipe(
		Effect.match({
			onSuccess: () => InvitationFormMessage.FinishedStartUpgrade(),
			onFailure: () => InvitationFormMessage.FinishedStartUpgrade(),
		}),
	),
)

// The invite form wired to the API: `InvitationForm(h, { props: { defaultEmail? }, onEmit: { Submitted: () => msg } })`.
export const InvitationForm = Html.component({
	name: 'CloudInvitationForm',
	props: InvitationFormProps,
	model: Schema.Struct({
		upgradeRequiredMessage: Schema.NullOr(Schema.String),
		errorMessage: Schema.NullOr(Schema.String),
		// `create.isPending` and `startUpgrade.isPending`.
		isCreating: Schema.Boolean,
		isUpgrading: Schema.Boolean,
	}),
	message: InvitationFormMessage,
	events: InvitationFormEvents,
	restore: false,
}).make({
	init: () => ({ upgradeRequiredMessage: null, errorMessage: null, isCreating: false, isUpgrading: false }),
	update: {
		SubmittedForm: ($, input) =>
			$.evolve({ isCreating: true }).run(
				CreateInvitation.make({
					email: input.email,
					roleSlug: input.roleSlug,
					expiresInDays: input.expiresInDays,
				}),
			),
		RequestedUpgrade: ($) => $.evolve({ isUpgrading: true }).run(StartUpgrade.make({})),
		SucceededCreate: ($) =>
			$.evolve({ isCreating: false, errorMessage: null, upgradeRequiredMessage: null }).emit(
				InvitationFormEvents.Submitted(),
			),
		FailedCreate: ($, { errorMessage }) => $.evolve({ isCreating: false, errorMessage }),
		FailedCreateUpgradeRequired: ($, { upgradeRequiredMessage }) =>
			$.evolve({ isCreating: false, upgradeRequiredMessage }),
		FinishedStartUpgrade: ($) => $.evolve({ isUpgrading: false }),
	},
	view: (h, model) =>
		InvitationFormPresentation(h, {
			props: {
				defaultEmail: h.props.defaultEmail,
				isPending: model.isCreating,
				errorMessage: model.errorMessage,
				upgradeRequiredMessage: model.upgradeRequiredMessage,
				isUpgradePending: model.isUpgrading,
				canUpgrade: true,
			},
			onEmit: {
				Submitted: ({ email, roleSlug, expiresInDays }) =>
					InvitationFormMessage.SubmittedForm({ email, roleSlug, expiresInDays }),
				RequestedUpgrade: () => InvitationFormMessage.RequestedUpgrade(),
			},
		}),
})
