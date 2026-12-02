import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card, CardContent, CardHeader, CardTitle } from '@humanlayer/ui/components/card.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import * as Sentry from '@sentry/react'
import { Data, Effect, Schema, Stream } from 'effect'
import { ArrowLeft, Building2, Home } from 'lucide'
import { toast } from 'sonner'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { apiQueryStream, readApi, readQueryClient } from '@/effect-ui/query.ui'
import { hrefOf, navigate, readRouter } from '@/effect-ui/router.ui'
import { switchOrganization } from '@/hooks/useSwitchOrganization.ui'
import { consumeAuthReturnTo } from '@/utils/auth-route-state'

const Invitation = Schema.Struct({ id: Schema.String, token: Schema.String, organizationName: Schema.String })

const OrganizationsJoinMessage = UiSchema.TaggedEnum({
	ChangedInvitations: { invitations: Schema.Array(Invitation), isLoading: Schema.Boolean },
	ChangedHasOrganization: { hasOrganization: Schema.Boolean },
	ClickedBack: {},
	ClickedGoHome: {},
	ClickedAcceptInvitation: { token: Schema.String },
	SucceededAcceptInvitation: {},
	FailedAcceptInvitation: {},
})

class RequestFailed extends Data.TaggedError('RequestFailed')<{ readonly cause: unknown }> {}

const attempt = <A>(run: () => Promise<A>) =>
	Effect.tryPromise({ try: run, catch: (cause) => new RequestFailed({ cause }) })

const messageOf = (error: unknown) =>
	typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string'
		? error.message
		: ''

// `acceptMutation.mutate(token)`: the request, then everything its `onSuccess` did (toast, cache refresh, switching to
// the organization, leaving for the stored return route or /artifacts); a failure anywhere in it was the `onError`.
const AcceptInvitation = Command.make(
	'cloud/organizations/AcceptInvitation',
	{ args: { token: Schema.String } },
	({ token }) =>
		Effect.gen(function* () {
			const { client, queryClient: apiQueryClient } = readApi()
			const data = yield* attempt(() => client.auth.user.invitations.accept({ invitationToken: token }))
			yield* Effect.sync(() => toast.success('Invitation accepted!'))
			yield* attempt(() =>
				Promise.all([
					readQueryClient().invalidateQueries({
						queryKey: apiQueryClient.auth.user.invitations.list.key({}),
					}),
					readQueryClient().invalidateQueries({
						queryKey: apiQueryClient.auth.user.organizations.list.key({}),
					}),
				]),
			)
			yield* switchOrganization({ organizationId: data.organizationId })
			const returnTo = consumeAuthReturnTo()
			if (returnTo) {
				yield* navigate({
					to: returnTo.pathname,
					search: returnTo.search,
					hash: returnTo.hash,
					replace: true,
					// SAFETY: the stored return route was validated as an in-app path when it was captured; its type is only `string`.
				} as never)
			} else {
				yield* navigate({ to: '/artifacts' })
			}
		}).pipe(
			Effect.tapError(({ cause: error }) =>
				Effect.sync(() => {
					Sentry.captureException(error instanceof Error ? error : new Error('Failed to accept invitation'), {
						tags: { action: 'invitation_accept' },
					})
					toast.error(messageOf(error) || 'Failed to accept invitation')
				}),
			),
			Effect.match({
				onSuccess: () => OrganizationsJoinMessage.SucceededAcceptInvitation(),
				onFailure: () => OrganizationsJoinMessage.FailedAcceptInvitation(),
			}),
		),
)

// `router.history.back()`.
const GoBack = Command.make('cloud/organizations/GoBack', { args: {} }, () =>
	Effect.sync(() => {
		readRouter().history.back()
		return Component.noop
	}),
)

const GoHome = Command.make('cloud/organizations/GoHome', { args: {} }, () =>
	navigate({ to: '/' }).pipe(Effect.as(Component.noop)),
)

const invitationRow = <Msg>(h: Html.H<Msg>, invitation: typeof Invitation.Type, accepting: boolean, onClick: Msg) =>
	Button(h, { variant: 'outline', class: 'group w-full justify-between gap-3' })
		.key(invitation.id)
		.disabled(accepting)
		.on('click', onClick)
		.children(
			h.span
				.class('flex items-center gap-3')
				.children(
					Icon(h, 'Building2', Building2, { class: 'h-4 w-4' }),
					h.span.class('truncate').children(invitation.organizationName),
				),
			accepting
				? SyncGridAnimation(h, { variant: 'snake', size: 'sm', speed: 120 })
				: h.span.class('text-xs text-muted-foreground group-hover:text-background').children('Accept'),
		)

const invitationsBody = <Msg>(
	h: Html.H<Msg>,
	model: {
		readonly isLoading: boolean
		readonly invitations: ReadonlyArray<typeof Invitation.Type>
		readonly accepting: boolean
	},
	accept: (token: string) => Msg,
) => {
	if (model.isLoading) {
		return h.div
			.class('flex justify-center py-8')
			.children(SyncGridAnimation(h, { variant: 'snake', size: 'md', speed: 120 }))
	}
	if (model.invitations.length === 0) {
		return h.p.class('text-center text-muted-foreground py-8').children('No pending invitations.')
	}
	return h.div
		.class('space-y-2')
		.children(
			model.invitations.map((invitation) =>
				invitationRow(h, invitation, model.accepting, accept(invitation.token)),
			),
		)
}

// The `/organizations/join` page: pending invitations to accept.
export const OrganizationsJoinRoute = Html.component({
	name: 'OrganizationsJoinRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({
		invitations: Schema.Array(Invitation),
		// `invitationsQuery.isLoading`.
		isLoading: Schema.Boolean,
		// `organizationId` is set.
		hasOrganization: Schema.Boolean,
		// `acceptMutation.isPending`.
		accepting: Schema.Boolean,
	}),
	message: OrganizationsJoinMessage,
	restore: false,
}).make({
	init: () => ({
		invitations: [],
		isLoading: true,
		hasOrganization: Boolean(readBridge(AuthBridge).organizationId),
		accepting: false,
	}),
	update: {
		ChangedInvitations: ($, { invitations, isLoading }) => $.evolve({ invitations, isLoading }),
		ChangedHasOrganization: ($, { hasOrganization }) => $.evolve({ hasOrganization }),
		ClickedBack: ($) => $.evolve({}).run(GoBack.make({})),
		ClickedGoHome: ($) => $.evolve({}).run(GoHome.make({})),
		ClickedAcceptInvitation: ($, { token }) => $.evolve({ accepting: true }).run(AcceptInvitation.make({ token })),
		SucceededAcceptInvitation: ($) => $.evolve({ accepting: false }),
		FailedAcceptInvitation: ($) => $.evolve({ accepting: false }),
	},
	subscriptions: () => [
		Subscription.make(
			'organizations-join-auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => Boolean(auth.organizationId)),
				Stream.changes,
				Stream.map((hasOrganization) => OrganizationsJoinMessage.ChangedHasOrganization({ hasOrganization })),
			),
		),
		Subscription.make(
			'organizations-join-invitations',
			apiQueryStream(({ client, queryClient }) => ({
				queryKey: queryClient.auth.user.invitations.list.key({}),
				queryFn: () => client.auth.user.invitations.list({}),
				refetchInterval: 10_000,
			})).pipe(
				Stream.map((result) =>
					OrganizationsJoinMessage.ChangedInvitations({
						invitations: (result.data?.invitations ?? []).map((invitation) => ({
							id: invitation.id,
							token: invitation.token,
							organizationName: invitation.organization?.name || 'Unknown Organization',
						})),
						isLoading: result.isLoading,
					}),
				),
			),
		),
	],
	view: (h, model) =>
		h.div.class('flex h-screen items-center justify-center p-4').children(
			Card(h, { class: 'w-full max-w-md p-4' }).children(
				CardHeader(h).children(
					Button(h, { variant: 'ghost', size: 'sm', class: 'w-fit -ml-2 mb-2' })
						.on('click', OrganizationsJoinMessage.ClickedBack())
						.children(Icon(h, 'ArrowLeft', ArrowLeft, { class: 'h-4 w-4 mr-2' }), 'Back'),
					CardTitle(h, { class: 'font-mono uppercase tracking-wider' }).children('Pending Invitations'),
				),
				CardContent(h).children(
					invitationsBody(h, model, (token) => OrganizationsJoinMessage.ClickedAcceptInvitation({ token })),
					model.hasOrganization
						? h.div.class('pt-4 border-t border-border').children(
								Button(h, {
									variant: 'ghost',
									class: 'w-full gap-2',
									element: h.a.attr('href', hrefOf({ to: '/' })),
								})
									.on(
										'click',
										({ button, ctrl, meta, shift, alt }) =>
											button === 0 && !ctrl && !meta && !shift && !alt
												? OrganizationsJoinMessage.ClickedGoHome()
												: undefined,
										{ preventDefault: true },
									)
									.children(Icon(h, 'Home', Home, { class: 'h-4 w-4' }), 'Go Home'),
							)
						: null,
				),
			),
		),
})
