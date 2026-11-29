import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card, CardHeader } from '@humanlayer/ui/components/card.ui'
import { Separator } from '@humanlayer/ui/components/separator.ui'
import { Skeleton } from '@humanlayer/ui/components/skeleton.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { isDefinedError } from '@orpc/client'
import { Effect, Schema, Stream } from 'effect'
import { AlertCircle, Building2, RefreshCw } from 'lucide'
import { toast } from 'sonner'

import { CreateOrganizationLink } from '@/components/organizations/CreateOrganizationLink.ui'
import { InvitationListItem } from '@/components/organizations/InvitationListItem.ui'
import { OrganizationListItem } from '@/components/organizations/OrganizationListItem.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { apiQueryStream, mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'
import { navigate } from '@/effect-ui/router.ui'
import { browserSwitchOrganization } from '@/hooks/use-browser-auth.ui'
import { captureException } from '@/integrations/sentry/sentry'
import { logger } from '@/lib/logger'

const retryDelay = (attemptIndex: number) => Math.min(1000 * 2 ** attemptIndex, 30000)

const organizationListStream = (enabled: boolean) =>
	apiQueryStream((api) =>
		api.queryClient.auth.user.organizations.list.queryOptions({
			enabled,
			refetchInterval: 5_000,
			retry: 3,
			retryDelay,
		}),
	).pipe(
		Stream.map(({ data, isLoading, isError }) => ({ organizations: data?.organizations, isLoading, isError })),
		Stream.changesWith(
			(left, right) =>
				left.organizations === right.organizations &&
				left.isLoading === right.isLoading &&
				left.isError === right.isError,
		),
	)

const invitationListStream = (enabled: boolean) =>
	apiQueryStream((api) =>
		api.queryClient.auth.user.invitations.list.queryOptions({
			enabled,
			refetchInterval: 10_000,
			retry: 3,
			retryDelay,
		}),
	).pipe(
		Stream.map(({ data, isLoading, isError }) => ({ invitations: data?.invitations, isLoading, isError })),
		Stream.changesWith(
			(left, right) =>
				left.invitations === right.invitations &&
				left.isLoading === right.isLoading &&
				left.isError === right.isError,
		),
	)

type OrganizationList = Stream.Success<ReturnType<typeof organizationListStream>>
type InvitationList = Stream.Success<ReturnType<typeof invitationListStream>>

const OrganizationSelectPageMessage = UiSchema.TaggedEnum({
	ChangedAuthLoading: { isLoading: Schema.Boolean },
	ChangedOrganizationList: {
		organizations: opaque<OrganizationList['organizations']>(),
		isLoading: Schema.Boolean,
		isError: Schema.Boolean,
	},
	ChangedInvitationList: {
		invitations: opaque<InvitationList['invitations']>(),
		isLoading: Schema.Boolean,
		isError: Schema.Boolean,
	},
	ClickedRetry: {},
	RequestedSelectOrganization: { organizationId: Schema.String },
	RequestedAcceptInvitation: { token: Schema.String },
	FailedSelectOrganization: {},
	SucceededAcceptInvitation: {},
	FailedAcceptInvitation: {},
})

// `refetchOrganizationList()` and `refetchInvitationList()`.
const RefetchLists = Command.make('app/organizations/RefetchLists', {}, () =>
	Effect.promise(() => {
		const { queryClient: api } = readApi()
		const client = readQueryClient()
		return Promise.all([
			client.refetchQueries({ queryKey: api.auth.user.organizations.list.key() }),
			client.refetchQueries({ queryKey: api.auth.user.invitations.list.key() }),
		])
	}).pipe(Effect.as(Component.noop)),
)

// `handleOrganizationSelect`: switch, then go home. A failure is logged, reported and toasted, and the page is usable again.
const SelectOrganization = Command.make(
	'app/organizations/SelectOrganization',
	{ args: { organizationId: Schema.String } },
	({ organizationId }) =>
		browserSwitchOrganization({ organizationId }).pipe(
			Effect.andThen(navigate({ to: '/' })),
			Effect.match({
				onSuccess: () => Component.noop,
				onFailure: ({ cause: error }) => {
					logger.error('Failed to select organization:', error)
					captureException(error instanceof Error ? error : new Error(String(error)), {
						tags: { action: 'selectOrganization' },
						extra: { organizationId },
					})
					toast.error('Failed to select organization. Please try again.')
					return OrganizationSelectPageMessage.FailedSelectOrganization()
				},
			}),
		),
)

// The accept mutation: its `onSuccess` (refresh both lists, switch to the organization, go home) is part of the run, so
// the page is "accepting" until it is done, and a failure anywhere in it is the mutation's `onError` toast.
const AcceptInvitation = Command.make(
	'app/organizations/AcceptInvitation',
	{ args: { invitationToken: Schema.String } },
	({ invitationToken }) =>
		mutate(readApi().queryClient.auth.user.invitations.accept.mutationOptions({}), { invitationToken }).pipe(
			Effect.tap((result) =>
				Effect.gen(function* () {
					const { queryClient: api } = readApi()
					const client = readQueryClient()
					yield* Effect.promise(() =>
						Promise.all([
							client.invalidateQueries({ queryKey: api.auth.user.organizations.list.key() }),
							client.invalidateQueries({ queryKey: api.auth.user.invitations.list.key() }),
						]),
					)
					if (result.organizationId) {
						yield* browserSwitchOrganization({ organizationId: result.organizationId })
						yield* navigate({ to: '/' })
					}
				}),
			),
			Effect.match({
				onSuccess: () => OrganizationSelectPageMessage.SucceededAcceptInvitation(),
				onFailure: (error) => {
					if (isDefinedError(error)) {
						toast.error(error.data?.message || 'Failed to accept invitation')
					} else {
						toast.error('Failed to accept invitation')
					}
					return OrganizationSelectPageMessage.FailedAcceptInvitation()
				},
			}),
		),
)

// The `/auth/organizations/select` route's page: pick an organization, accept an invitation or create one.
export const OrganizationSelectPage = Html.component({
	name: 'OrganizationSelectPage',
	props: Schema.Struct({}),
	model: Schema.Struct({
		isAuthLoading: Schema.Boolean,
		isSwitching: Schema.Boolean,
		isAccepting: Schema.Boolean,
		organizations: opaque<OrganizationList['organizations']>(),
		organizationListIsLoading: Schema.Boolean,
		organizationListIsError: Schema.Boolean,
		invitations: opaque<InvitationList['invitations']>(),
		invitationListIsLoading: Schema.Boolean,
		invitationListIsError: Schema.Boolean,
	}),
	message: OrganizationSelectPageMessage,
}).make({
	init: () => ({
		isAuthLoading: readBridge(AuthBridge).isLoading,
		isSwitching: false,
		isAccepting: false,
		organizations: undefined,
		organizationListIsLoading: true,
		organizationListIsError: false,
		invitations: undefined,
		invitationListIsLoading: true,
		invitationListIsError: false,
	}),
	update: {
		ChangedAuthLoading: ($, { isLoading }) => $.evolve({ isAuthLoading: isLoading }),
		ChangedOrganizationList: ($, { organizations, isLoading, isError }) =>
			$.evolve({
				organizations,
				organizationListIsLoading: isLoading,
				organizationListIsError: isError,
			}),
		ChangedInvitationList: ($, { invitations, isLoading, isError }) =>
			$.evolve({
				invitations,
				invitationListIsLoading: isLoading,
				invitationListIsError: isError,
			}),
		ClickedRetry: ($) => $.run(RefetchLists.make()),
		RequestedSelectOrganization: ($, { organizationId }) =>
			$.evolve({ isSwitching: true }).run(SelectOrganization.make({ organizationId })),
		RequestedAcceptInvitation: ($, { token }) =>
			$.evolve({ isAccepting: true }).run(AcceptInvitation.make({ invitationToken: token })),
		FailedSelectOrganization: ($) => $.evolve({ isSwitching: false }),
		SucceededAcceptInvitation: ($) => $.evolve({ isAccepting: false }),
		FailedAcceptInvitation: ($) => $.evolve({ isAccepting: false }),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'auth-loading',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ isLoading }) => isLoading),
				Stream.changes,
				Stream.map((isLoading) => OrganizationSelectPageMessage.ChangedAuthLoading({ isLoading })),
			),
		),
		Subscription.make('organization-list', !model.isAuthLoading, (enabled) =>
			organizationListStream(enabled).pipe(
				Stream.map((list) => OrganizationSelectPageMessage.ChangedOrganizationList(list)),
			),
		),
		Subscription.make('invitation-list', !model.isAuthLoading, (enabled) =>
			invitationListStream(enabled).pipe(
				Stream.map((list) => OrganizationSelectPageMessage.ChangedInvitationList(list)),
			),
		),
	],
	view: (h, model) => {
		const organizations = model.organizations ?? []
		const invitations = model.invitations ?? []
		const isLoading = model.isAuthLoading || (model.organizationListIsLoading && model.invitationListIsLoading)
		const isError = model.organizationListIsError && model.invitationListIsError
		const isDisabled = model.isSwitching || model.isAccepting
		const page = h.div.class('flex flex-col h-full grow items-center justify-center bg-background')

		if (isLoading) {
			return page.children(
				Card(h, { class: 'w-md p-6 text-center' }).children(
					CardHeader(h, { class: 'flex flex-col gap-4 w-full items-center' }).children(
						SyncGridAnimation(h, {
							variant: 'snake',
							speed: 120,
							class: 'mx-auto mb-4 w-12 text-muted-foreground',
						}),
						h.p.class('text-xl font-semibold').children('Loading Organizations'),
						h.p.class('text-muted-foreground').children('Please wait while we fetch your organizations…'),
					),
				),
			)
		}

		if (isError) {
			return page.children(
				Card(h, { class: 'w-md p-6 text-center' }).children(
					CardHeader(h, { class: 'flex flex-col gap-4 w-full items-center' }).children(
						Icon(h, 'AlertCircle', AlertCircle, { class: 'mx-auto mb-4 size-12 text-destructive' }),
						h.p.class('text-xl font-semibold').children('Unable to Load Organizations'),
						h.p
							.class('text-muted-foreground')
							.children(
								"We couldn't fetch your organizations. Please check your connection and try again.",
							),
						Button(h, { class: 'mt-4' })
							.on('click', OrganizationSelectPageMessage.ClickedRetry())
							.children(Icon(h, 'RefreshCw', RefreshCw, { class: 'mr-2 h-4 w-4' }), 'Retry'),
					),
				),
			)
		}

		return page.children(
			Card(h, { class: 'w-md p-6 text-center' }).children(
				CardHeader(h, { class: 'flex flex-col gap-2 w-full items-center' }).children(
					Icon(h, 'Building2', Building2, { class: 'mx-auto mb-4 size-12 text-muted-foreground' }),
					h.p.class('text-xl font-semibold').children('Organization Required'),
					h.p.class('text-muted-foreground').children('Please select or create an organization.'),
				),
				Separator(h),

				// Organizations list
				model.organizationListIsLoading
					? h.div
							.class('space-y-2 p-4')
							.children(Skeleton(h, { class: 'h-12 w-full' }), Skeleton(h, { class: 'h-12 w-full' }))
					: organizations.length > 0
						? h.div.class('flex flex-col gap-2 my-4').children(
								organizations.map((org) =>
									OrganizationListItem(h, {
										key: org.organizationId,
										props: {
											organization: org,
											domains: org.domains,
											isLoading: model.isSwitching,
											disabled: isDisabled,
										},
										onEmit: {
											RequestedSelect: ({ organizationId }) =>
												OrganizationSelectPageMessage.RequestedSelectOrganization({
													organizationId,
												}),
										},
									}),
								),
							)
						: h.div
								.class('border border-dashed p-8 text-center my-4')
								.children(
									h.p
										.class('text-sm text-muted-foreground')
										.children("You don't belong to any organizations yet"),
								),

				h.div
					.class('flex flex-row justify-between items-center my-4')
					.children(Separator(h, { class: '!w-[45%]' }), 'OR', Separator(h, { class: '!w-[45%]' })),

				// Invitations section
				invitations.length > 0 &&
					h.div.class('flex flex-col gap-2 mb-4').children(
						h.p.class('text-sm text-muted-foreground mb-2').children('Pending Invitations'),
						invitations.map((invitation) =>
							InvitationListItem(h, {
								key: invitation.id,
								props: { invitation, isAccepting: model.isAccepting, disabled: isDisabled },
								onEmit: {
									RequestedAccept: ({ token }) =>
										OrganizationSelectPageMessage.RequestedAcceptInvitation({ token }),
								},
							}),
						),
					),

				// Create organization link
				CreateOrganizationLink(h, {
					props: {
						compact: invitations.length > 0,
						disabled: isDisabled,
						className: invitations.length === 0 ? 'w-full' : '',
					},
				}),
			),
		)
	},
})
