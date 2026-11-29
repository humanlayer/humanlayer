import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { InvitationForm } from '@humanlayer/ui/administration/InvitationForm.ui'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { isDefinedError } from '@orpc/client'
import * as Sentry from '@sentry/react'
import { Effect, Schema } from 'effect'
import { toast } from 'sonner'

import { getBillingCheckoutClient } from '@/domains/billing/checkout-client'
import { hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import { mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { openExternal } from '@/lib/url-opener'

export const InvitationDialogProps = Schema.Struct({
	open: Schema.Boolean,
	defaultEmail: Schema.optional(Schema.String),
	description: Schema.optional(Schema.String),
})

// `onOpenChange(false)`: the dialog only ever asks to close.
export const InvitationDialogEvents = UiSchema.TaggedEnum({ RequestedClose: {} })

const InvitationDialogMessage = UiSchema.TaggedEnum({
	RequestedCloseInvitationDialog: {},
	SubmittedInvitationForm: {
		email: Schema.String,
		roleSlug: Schema.Literals(['admin', 'member']),
		expiresInDays: Schema.Number,
	},
	RequestedUpgradeFromForm: {},
	SucceededCreateInvitation: {},
	FailedCreateInvitation: {
		errorMessage: Schema.NullOr(Schema.String),
		upgradeRequiredMessage: Schema.NullOr(Schema.String),
	},
	SucceededStartUpgrade: {},
	FailedStartUpgrade: {},
})

// `refreshQueue`: the access request lists and the unread count, as the React dialog invalidated them.
const refreshQueue = () => {
	const { queryClient: api, authScope } = readApi()
	const cache = readQueryClient()
	const listKeys = (['pending', 'archived'] as const).map((status) => {
		const options = api.auth.admin.accessRequests.list.queryOptions({ input: { status } })
		return [...options.queryKey, authScope]
	})
	const countOptions = api.auth.admin.accessRequests.unreadCount.queryOptions({ input: {} })
	return Promise.all([
		...listKeys.map((queryKey) => cache.invalidateQueries({ queryKey })),
		cache.invalidateQueries({ queryKey: [...countOptions.queryKey, authScope] }),
	])
}

// `useMutation(api.auth.admin.invitations.create.mutationOptions(...))` and its `mutate`.
const CreateInvitation = Command.make(
	'app/administration/CreateInvitation',
	{
		args: {
			email: Schema.String,
			roleSlug: Schema.Literals(['admin', 'member']),
			expiresInDays: Schema.Number,
		},
	},
	(input) =>
		Effect.suspend(() => {
			const { queryClient: api, authScope } = readApi()
			const cache = readQueryClient()
			const invitationsKey = [...api.auth.admin.invitations.list.key(), authScope]
			return mutate(
				api.auth.admin.invitations.create.mutationOptions({
					onSuccess: async () => {
						await Promise.all([cache.invalidateQueries({ queryKey: invitationsKey }), refreshQueue()])
					},
					onError: async (error) => {
						if (isDefinedError(error) && error.code === 'UPGRADE_REQUIRED') {
							return
						}
						if (
							isDefinedError(error) &&
							(error.code === 'ALREADY_INVITED' || error.code === 'ALREADY_A_MEMBER')
						) {
							await refreshQueue()
							return
						}
						Sentry.captureException(error, { tags: { action: 'create_native_invitation' } })
					},
				}),
				input,
			).pipe(
				Effect.tap(() =>
					Effect.sync(() => {
						toast.success('Invitation sent')
					}),
				),
				Effect.match({
					onSuccess: () => InvitationDialogMessage.SucceededCreateInvitation(),
					onFailure: (error) => {
						if (isDefinedError(error) && error.code === 'UPGRADE_REQUIRED') {
							return InvitationDialogMessage.FailedCreateInvitation({
								errorMessage: null,
								upgradeRequiredMessage: error.data.message,
							})
						}
						if (
							isDefinedError(error) &&
							(error.code === 'ALREADY_INVITED' || error.code === 'ALREADY_A_MEMBER')
						) {
							return InvitationDialogMessage.FailedCreateInvitation({
								errorMessage: error.data.message,
								upgradeRequiredMessage: null,
							})
						}
						return InvitationDialogMessage.FailedCreateInvitation({
							errorMessage: error.message || 'Failed to send invitation',
							upgradeRequiredMessage: null,
						})
					},
				}),
			)
		}),
)

// `useMutation(api.billing.startUpgrade.mutationOptions(...))` and its `mutate`.
const StartUpgrade = Command.make('app/administration/StartUpgrade', {}, () =>
	Effect.suspend(() =>
		mutate(
			readApi().queryClient.billing.startUpgrade.mutationOptions({
				onSuccess: async (result) => openExternal(result.url),
				onError: (error) => {
					Sentry.captureException(error)
					toast.error('Unable to start upgrade checkout')
				},
			}),
			{ checkoutAttemptId: crypto.randomUUID(), client: getBillingCheckoutClient() },
		),
	).pipe(
		Effect.match({
			onSuccess: () => InvitationDialogMessage.SucceededStartUpgrade(),
			onFailure: () => InvitationDialogMessage.FailedStartUpgrade(),
		}),
	),
)

/**
 * The admin's invitation dialog. Call: `InvitationDialog(h, { props: { open, defaultEmail, description }, onEmit: { RequestedClose: () => msg } })`.
 * Escape and an outside press ask to close, as Radix's did; React's `onEscapeKeyDown` `stopPropagation` has no
 * equivalent (a handler cannot stop a key), so Escape also reaches handlers further up.
 */
export const InvitationDialog = Html.component({
	name: 'InvitationDialog',
	props: InvitationDialogProps,
	model: Schema.Struct({
		errorMessage: Schema.NullOr(Schema.String),
		upgradeRequiredMessage: Schema.NullOr(Schema.String),
		isCreating: Schema.Boolean,
		isUpgrading: Schema.Boolean,
	}),
	message: InvitationDialogMessage,
	events: InvitationDialogEvents,
}).make({
	init: () => ({ errorMessage: null, upgradeRequiredMessage: null, isCreating: false, isUpgrading: false }),
	update: {
		RequestedCloseInvitationDialog: ($) => $.emit(InvitationDialogEvents.RequestedClose()),
		SubmittedInvitationForm: ($, input) =>
			$.evolve({ errorMessage: null, upgradeRequiredMessage: null, isCreating: true }).run(
				CreateInvitation.make({
					email: input.email,
					roleSlug: input.roleSlug,
					expiresInDays: input.expiresInDays,
				}),
			),
		RequestedUpgradeFromForm: ($) => $.evolve({ isUpgrading: true }).run(StartUpgrade.make({})),
		SucceededCreateInvitation: ($) => $.evolve({ isCreating: false }).emit(InvitationDialogEvents.RequestedClose()),
		FailedCreateInvitation: ($, { errorMessage, upgradeRequiredMessage }) =>
			$.evolve({ isCreating: false, errorMessage, upgradeRequiredMessage }),
		SucceededStartUpgrade: ($) => $.evolve({ isUpgrading: false }),
		FailedStartUpgrade: ($) => $.evolve({ isUpgrading: false }),
	},
	subscriptions: ({ props }) => [
		// `HotkeyScopeBoundary scope isActive={open} rootScopeDisabled`.
		props.open &&
			Subscription.make(
				'invitation-dialog-scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.ADMIN_INVITATION_DIALOG,
					rootScopeDisabled: true,
					componentName: 'AdminInvitationDialog',
				}),
			),
	],
	view: (h, model) =>
		Dialog(h, {
			props: { open: h.props.open },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => InvitationDialogMessage.RequestedCloseInvitationDialog(),
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					children: [
						DialogHeader(h).children(
							DialogTitle(h, dialog).children('Send invitation'),
							DialogDescription(h, dialog).children(
								h.props.description ?? 'Invite a new user to join your organization.',
							),
						),
						InvitationForm(h, {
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
									InvitationDialogMessage.SubmittedInvitationForm({ email, roleSlug, expiresInDays }),
								RequestedUpgrade: () => InvitationDialogMessage.RequestedUpgradeFromForm(),
							},
						}),
					],
				}) ?? h.text(''),
		}),
})
