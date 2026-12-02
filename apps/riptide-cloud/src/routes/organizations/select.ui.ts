import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card, CardContent, CardHeader, CardTitle } from '@humanlayer/ui/components/card.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import * as Sentry from '@sentry/react'
import { Effect, Schema, Stream } from 'effect'
import { Building2, Home, Mail, Plus } from 'lucide'
import { toast } from 'sonner'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { apiQueryStream } from '@/effect-ui/query.ui'
import { hrefOf, navigate } from '@/effect-ui/router.ui'
import { switchOrganization } from '@/hooks/useSwitchOrganization.ui'
import { consumeAuthReturnTo } from '@/utils/auth-route-state'

const Organization = Schema.Struct({ organizationId: Schema.String, organizationName: Schema.String })

const Destination = Schema.Literals(['/organizations/join', '/organizations/create', '/'])

const OrganizationsSelectMessage = UiSchema.TaggedEnum({
	ChangedOrganizations: { organizations: Schema.Array(Organization), isLoading: Schema.Boolean },
	ChangedInvitationCount: { count: Schema.Number },
	ChangedHasOrganization: { hasOrganization: Schema.Boolean },
	ClickedOrganization: { organizationId: Schema.String },
	FailedSwitchOrganization: {},
	ClickedLink: { to: Destination },
})

// `handleSelectOrg`'s `try` body: switch, then leave for the stored return route or /artifacts. Success leaves the
// page, so only a failure reports back.
const SwitchToOrganization = Command.make(
	'cloud/organizations/SwitchToOrganization',
	{ args: { organizationId: Schema.String } },
	({ organizationId }) =>
		Effect.gen(function* () {
			yield* switchOrganization({ organizationId })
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
				Effect.logError('Failed to switch org:', error).pipe(
					Effect.andThen(
						Effect.sync(() => {
							Sentry.captureException(
								error instanceof Error ? error : new Error('Failed to switch organization'),
								{ tags: { action: 'org_switch' } },
							)
							toast.error('Failed to switch organization')
						}),
					),
				),
			),
			Effect.match({
				onSuccess: () => Component.noop,
				onFailure: () => OrganizationsSelectMessage.FailedSwitchOrganization(),
			}),
		),
)

const GoToDestination = Command.make('cloud/organizations/GoToDestination', { args: { to: Destination } }, ({ to }) =>
	navigate({ to }).pipe(Effect.as(Component.noop)),
)

// `<Button asChild><Link to>`: a link whose plain left click navigates inside the app.
const linkButton = <Msg>(
	h: Html.H<Msg>,
	input: { readonly to: typeof Destination.Type; readonly variant: 'outline' | 'ghost' },
	onClick: Msg,
) =>
	Button(h, {
		variant: input.variant,
		class: 'w-full gap-2',
		element: h.a.attr('href', hrefOf({ to: input.to })),
	})
		.key(input.to)
		.on(
			'click',
			({ button, ctrl, meta, shift, alt }) =>
				button === 0 && !ctrl && !meta && !shift && !alt ? onClick : undefined,
			{ preventDefault: true },
		)

// The `/organizations/select` page: pick an organization to switch to.
export const OrganizationsSelectRoute = Html.component({
	name: 'OrganizationsSelectRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({
		organizations: Schema.Array(Organization),
		// `orgsQuery.isLoading`.
		isLoading: Schema.Boolean,
		invitationCount: Schema.Number,
		// `organizationId` is set.
		hasOrganization: Schema.Boolean,
		// The organization being switched to.
		switching: Schema.NullOr(Schema.String),
	}),
	message: OrganizationsSelectMessage,
	restore: false,
}).make({
	init: () => ({
		organizations: [],
		isLoading: true,
		invitationCount: 0,
		hasOrganization: Boolean(readBridge(AuthBridge).organizationId),
		switching: null,
	}),
	update: {
		ChangedOrganizations: ($, { organizations, isLoading }) => $.evolve({ organizations, isLoading }),
		ChangedInvitationCount: ($, { count }) => $.evolve({ invitationCount: count }),
		ChangedHasOrganization: ($, { hasOrganization }) => $.evolve({ hasOrganization }),
		ClickedOrganization: ($, { organizationId }) =>
			$.evolve({ switching: organizationId }).run(SwitchToOrganization.make({ organizationId })),
		FailedSwitchOrganization: ($) => $.evolve({ switching: null }),
		ClickedLink: ($, { to }) => $.evolve({}).run(GoToDestination.make({ to })),
	},
	subscriptions: () => [
		Subscription.make(
			'organizations-select-auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => Boolean(auth.organizationId)),
				Stream.changes,
				Stream.map((hasOrganization) => OrganizationsSelectMessage.ChangedHasOrganization({ hasOrganization })),
			),
		),
		Subscription.make(
			'organizations-select-organizations',
			apiQueryStream((api) => ({
				queryKey: api.queryClient.auth.user.organizations.list.key({}),
				queryFn: () => api.client.auth.user.organizations.list({}),
				enabled: api.authScope.userId !== null,
				staleTime: 30_000,
			})).pipe(
				Stream.map((result) =>
					OrganizationsSelectMessage.ChangedOrganizations({
						organizations: (result.data?.organizations ?? []).map((org) => ({
							organizationId: org.organizationId,
							organizationName: org.organizationName,
						})),
						isLoading: result.isLoading,
					}),
				),
			),
		),
		Subscription.make(
			'organizations-select-invitations',
			apiQueryStream((api) => ({
				queryKey: api.queryClient.auth.user.invitations.list.key({}),
				queryFn: () => api.client.auth.user.invitations.list({}),
				enabled: api.authScope.userId !== null,
				refetchInterval: 10_000,
			})).pipe(
				Stream.map((result) =>
					OrganizationsSelectMessage.ChangedInvitationCount({
						count: (result.data?.invitations ?? []).length,
					}),
				),
			),
		),
	],
	view: (h, model) => {
		if (model.isLoading) {
			return h.div
				.class('flex h-screen items-center justify-center')
				.children(SyncGridAnimation(h, { variant: 'snake', speed: 120, class: 'w-8' }))
		}

		const pendingCount = model.invitationCount

		return h.div.class('flex h-screen items-center justify-center p-4').children(
			Card(h, { class: 'w-full max-w-md' }).children(
				CardHeader(h, { class: 'p-6 text-center' }).children(
					CardTitle(h, { class: 'font-mono uppercase tracking-wider' }).children('Select Organization'),
				),
				CardContent(h, { class: 'space-y-6 px-6 pb-6' }).children(
					model.organizations.length === 0
						? h.p
								.class('text-center text-muted-foreground')
								.children("You don't belong to any organizations yet.")
						: h.div.class('space-y-2').children(
								model.organizations.map((org) =>
									Button(h, { variant: 'outline', class: 'w-full justify-start gap-3' })
										.key(org.organizationId)
										.disabled(model.switching !== null)
										.on(
											'click',
											OrganizationsSelectMessage.ClickedOrganization({
												organizationId: org.organizationId,
											}),
										)
										.children(
											Icon(h, 'Building2', Building2, { class: 'h-4 w-4' }),
											h.span.class('truncate').children(org.organizationName),
											model.switching === org.organizationId
												? SyncGridAnimation(h, {
														variant: 'snake',
														size: 'sm',
														speed: 120,
														class: 'ml-auto',
													})
												: null,
										),
								),
							),
					h.div
						.class('pt-4 border-t border-border')
						.children(
							h.div
								.class('flex flex-col gap-2')
								.children(
									pendingCount > 0
										? linkButton(
												h,
												{ to: '/organizations/join', variant: 'outline' },
												OrganizationsSelectMessage.ClickedLink({ to: '/organizations/join' }),
											).children(
												Icon(h, 'Mail', Mail, { class: 'h-4 w-4' }),
												`View ${pendingCount} pending invitation${pendingCount !== 1 ? 's' : ''}`,
											)
										: null,
									linkButton(
										h,
										{ to: '/organizations/create', variant: 'ghost' },
										OrganizationsSelectMessage.ClickedLink({ to: '/organizations/create' }),
									).children(Icon(h, 'Plus', Plus, { class: 'h-4 w-4' }), 'Create Organization'),
									model.hasOrganization
										? linkButton(
												h,
												{ to: '/', variant: 'ghost' },
												OrganizationsSelectMessage.ClickedLink({ to: '/' }),
											).children(Icon(h, 'Home', Home, { class: 'h-4 w-4' }), 'Go Home')
										: null,
								),
						),
				),
			),
		)
	},
})
