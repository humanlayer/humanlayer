import { Command, Component, Subscription, UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Schema, Stream } from 'effect'

import { AccessRequestsTable } from '@/components/AccessRequestsTable.ui'
import { InvitationForm } from '@/components/InvitationForm.ui'
import { InvitationsTable } from '@/components/InvitationsTable.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { navigate, readRouter, searchParamStream } from '@/effect-ui/router.ui'

const AdminInvitationsMessage = UiSchema.TaggedEnum({
	ChangedAuth: { isLoading: Schema.Boolean, isAdmin: Schema.Boolean },
	ChangedInvite: { invite: Schema.NullOr(Schema.String) },
	// `openInviteDialog(email?)`.
	RequestedOpenInviteDialog: { email: Schema.NullOr(Schema.String) },
	// `handleDialogOpenChange(false)`.
	RequestedCloseDialog: {},
})

// The `invite` search param, as `validateSearch` parsed it (an optional string).
const inviteOf = (value: unknown) => (typeof value === 'string' ? value : null)

// `navigate({ to: '/admin/invitations', search: {} })`: drops the `invite` param when the dialog closes.
const ClearInviteParam = Command.make('cloud/admin-invitations/ClearInviteParam', { args: {} }, () =>
	navigate({ to: '/admin/invitations', search: {} }).pipe(Effect.as(Component.noop)),
)

// The admin page: the access requests and invitations cards, and the invite dialog (opened by a card or by `?invite=`).
// Draw it as `AdminInvitationsRoute(h, { props: {} })`.
export const AdminInvitationsRoute = Html.component({
	name: 'AdminInvitationsRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({
		isLoading: Schema.Boolean,
		isAdmin: Schema.Boolean,
		invite: Schema.NullOr(Schema.String),
		// `localDialog`.
		localOpen: Schema.Boolean,
		localEmail: Schema.NullOr(Schema.String),
	}),
	message: AdminInvitationsMessage,
	restore: false,
}).make({
	init: () => {
		const auth = readBridge(AuthBridge)
		const search: Readonly<Record<string, unknown>> = readRouter().state.location.search
		return {
			isLoading: auth.isLoading,
			isAdmin: auth.roles?.includes('admin') === true,
			invite: inviteOf(search.invite),
			localOpen: false,
			localEmail: null,
		}
	},
	update: {
		ChangedAuth: ($, { isLoading, isAdmin }) => $.evolve({ isLoading, isAdmin }),
		ChangedInvite: ($, { invite }) => $.evolve({ invite }),
		RequestedOpenInviteDialog: ($, { email }) => $.evolve({ localOpen: true, localEmail: email }),
		RequestedCloseDialog: ($) => {
			const closed = $.evolve({ localOpen: false, localEmail: null })
			// `if (!open && invite)`: a truthy param.
			return $.model.invite ? closed.run(ClearInviteParam.make({})) : closed
		},
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'admin-invitations-auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => ({ isLoading: auth.isLoading, isAdmin: auth.roles?.includes('admin') === true })),
				Stream.changesWith((a, b) => a.isLoading === b.isLoading && a.isAdmin === b.isAdmin),
				Stream.map((auth) => AdminInvitationsMessage.ChangedAuth(auth)),
			),
		),
		Subscription.make(
			'admin-invitations-invite',
			searchParamStream('invite').pipe(
				Stream.map(inviteOf),
				Stream.changes,
				Stream.map((invite) => AdminInvitationsMessage.ChangedInvite({ invite })),
			),
		),
		// `navigate({ to: '/artifacts' })` for a signed-in user who is not an admin.
		!model.isLoading &&
			!model.isAdmin &&
			Subscription.make(
				'admin-invitations-redirect',
				Stream.fromEffect(navigate({ to: '/artifacts' })).pipe(Stream.drain),
			),
	],
	view: (h, model) => {
		if (model.isLoading || !model.isAdmin) {
			return View.text('')
		}

		const dialogOpen = model.localOpen || !!model.invite
		const defaultEmail = model.localOpen ? model.localEmail : model.invite

		return h.div.class('p-6 space-y-6').children(
			h.div.class('grid grid-cols-1 2xl:grid-cols-2 gap-6').children(
				AccessRequestsTable(h, {
					onEmit: {
						RequestedOpenInviteDialog: ({ email }) =>
							AdminInvitationsMessage.RequestedOpenInviteDialog({ email }),
					},
				}),
				InvitationsTable(h, {
					onEmit: {
						RequestedOpenInviteDialog: () =>
							AdminInvitationsMessage.RequestedOpenInviteDialog({ email: null }),
					},
				}),
			),
			Dialog(h, {
				// No trigger: Radix had nothing to return focus to.
				props: { open: dialogOpen, finalFocus: false },
				onEmit: {
					RequestedOpen: () => undefined,
					RequestedClose: () => AdminInvitationsMessage.RequestedCloseDialog(),
				},
				view: (dialog) =>
					DialogContent(h, dialog, {
						children: [
							DialogHeader(h).children(
								DialogTitle(h, dialog).children('Send Invitation'),
								DialogDescription(h, dialog).children('Invite a new user to join your organization'),
							),
							InvitationForm(h, {
								key: `${defaultEmail ?? ''}:${dialogOpen}`,
								props: { defaultEmail: defaultEmail ?? undefined },
								onEmit: { Submitted: () => AdminInvitationsMessage.RequestedCloseDialog() },
							}),
						],
					}) ?? View.text(''),
			}),
		)
	},
})
