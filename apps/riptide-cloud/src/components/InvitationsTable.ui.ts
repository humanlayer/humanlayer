import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { InvitationsTable as InvitationsTablePresentation } from '@humanlayer/ui/administration/InvitationsTable.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import * as Sentry from '@sentry/react'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { apiQueryStream, mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'

type InvitationList = RiptideApiOutputs['auth']['admin']['invitations']['list']

export const InvitationsTableEvents = UiSchema.TaggedEnum({
	// `onOpenInviteDialog()`.
	RequestedOpenInviteDialog: {},
})

const InvitationsTableMessage = UiSchema.TaggedEnum({
	ChangedInvitations: { invitations: opaque<QueryObserverResult<InvitationList>>() },
	ClickedRetry: {},
	ClickedRevoke: { invitationId: Schema.String },
	ClickedInvite: {},
	FinishedRevoke: {},
})

// `revoke.mutate(invitationId)`.
const RevokeInvitation = Command.make(
	'cloud/invitations-table/RevokeInvitation',
	{ args: { invitationId: Schema.String } },
	({ invitationId }) =>
		Effect.suspend(() => {
			const { client, queryClient: api } = readApi()
			const cache = readQueryClient()
			return mutate(
				{
					mutationFn: (id: string) => client.auth.admin.invitations.revoke({ invitationId: id }),
					onSuccess: async () => {
						await cache.invalidateQueries({ queryKey: api.auth.admin.invitations.list.key() })
						toast.success('Invitation revoked')
					},
					onError: (error) => {
						Sentry.captureException(error, { tags: { action: 'revoke_invitation' } })
						toast.error('Failed to revoke invitation')
					},
				},
				invitationId,
			)
		}).pipe(
			Effect.match({
				onSuccess: () => InvitationsTableMessage.FinishedRevoke(),
				onFailure: () => InvitationsTableMessage.FinishedRevoke(),
			}),
		),
)

// `invitations.refetch()`: a failure lands in the query's error state.
const RefetchInvitations = Command.make('cloud/invitations-table/RefetchInvitations', {}, () =>
	Effect.promise(() => {
		const key = readApi().queryClient.auth.admin.invitations.list.queryOptions({ input: {} }).queryKey
		return readQueryClient().refetchQueries({ queryKey: key, exact: true })
	}).pipe(Effect.as(Component.noop)),
)

// The invitations card of the admin page: `InvitationsTable(h, { onEmit: { RequestedOpenInviteDialog: () => msg }, key? })`.
export const InvitationsTable = Html.component({
	name: 'CloudInvitationsTable',
	model: Schema.Struct({
		// `useQuery(...)`: null until the observer has reported, as the hook's first render had no data.
		invitations: Schema.NullOr(opaque<QueryObserverResult<InvitationList>>()),
		// `revoke.isPending`.
		isRevoking: Schema.Boolean,
	}),
	message: InvitationsTableMessage,
	events: InvitationsTableEvents,
	restore: false,
}).make({
	init: () => ({ invitations: null, isRevoking: false }),
	update: {
		ChangedInvitations: ($, { invitations }) => $.evolve({ invitations }),
		ClickedRetry: ($) => $.run(RefetchInvitations.make({})),
		ClickedRevoke: ($, { invitationId }) =>
			$.evolve({ isRevoking: true }).run(RevokeInvitation.make({ invitationId })),
		ClickedInvite: ($) => $.emit(InvitationsTableEvents.RequestedOpenInviteDialog()),
		FinishedRevoke: ($) => $.evolve({ isRevoking: false }),
	},
	subscriptions: () => [
		Subscription.make(
			'invitations-table-list',
			apiQueryStream(({ queryClient }) => ({
				...queryClient.auth.admin.invitations.list.queryOptions({ input: {} }),
				refetchInterval: 30_000,
			})).pipe(Stream.map((invitations) => InvitationsTableMessage.ChangedInvitations({ invitations }))),
		),
	],
	view: (h, model) => {
		const { invitations } = model
		return InvitationsTablePresentation(h, {
			props: {
				invitations: invitations?.data?.invitations ?? [],
				isLoading: invitations === null || invitations.isLoading,
				error: invitations?.error,
				isRevokePending: model.isRevoking,
			},
			onEmit: {
				RequestedRetry: () => InvitationsTableMessage.ClickedRetry(),
				RequestedRevoke: ({ invitationId }) => InvitationsTableMessage.ClickedRevoke({ invitationId }),
				RequestedOpenInviteDialog: () => InvitationsTableMessage.ClickedInvite(),
			},
		})
	},
})
