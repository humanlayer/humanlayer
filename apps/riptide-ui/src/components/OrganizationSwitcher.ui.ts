import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { CompanyLogo } from '@humanlayer/ui/components/company-logo.ui'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
	type DropdownMenuParts,
} from '@humanlayer/ui/components/dropdown-menu.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import * as Sentry from '@sentry/react'
import type { useAuth } from '@workos-inc/authkit-react'
import { Effect, Schema, Stream } from 'effect'
import { Building2, ChevronsUpDown, LogOut, Plus } from 'lucide'
import { toast } from 'sonner'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { apiQueryStream } from '@/effect-ui/query.ui'
import { navigate } from '@/effect-ui/router.ui'
import { pendingAccessRequestCountStream } from '@/hooks/admin/usePendingAccessRequestCount.ui'
import { browserSwitchOrganization } from '@/hooks/use-browser-auth.ui'
import { captureException } from '@/integrations/sentry/sentry'
import { logger } from '@/lib/logger'

export const OrganizationSwitcherProps = Schema.Struct({ isOpen: Schema.Boolean })

// `setIsOpen(open)`: the dropdown's own changes and the explicit closes after a pick.
export const OrganizationSwitcherEvents = UiSchema.TaggedEnum({ RequestedOpen: {}, RequestedClose: {} })

const Organization = Schema.Struct({
	organizationId: Schema.String,
	organizationName: Schema.String,
	domain: Schema.optional(Schema.String),
})

const Destination = Schema.Literals([
	'/auth/organizations/create',
	'/auth/organizations/select',
	'/settings/access-requests',
	'/settings/users',
])

const AuthState = Schema.Struct({
	isLoading: Schema.Boolean,
	organizationId: Schema.NullOr(Schema.String),
	isAdmin: Schema.Boolean,
})

const OrganizationSwitcherMessage = UiSchema.TaggedEnum({
	ChangedAuth: { auth: AuthState },
	ChangedOrganizations: {
		organizations: Schema.Array(Organization),
		hasData: Schema.Boolean,
		isLoading: Schema.Boolean,
	},
	ChangedInvitationCount: { count: Schema.Number },
	ChangedPendingAccessRequestCount: { count: Schema.UndefinedOr(Schema.Number) },
	PickedMenuItem: { value: Schema.String },
	RequestedOpenMenu: {},
	RequestedCloseMenu: {},
	SucceededSwitchOrganization: {},
	FailedSwitchOrganization: {},
})

type OrganizationSwitcherMessage = typeof OrganizationSwitcherMessage.Type

const SwitchOrganization = Command.make(
	'app/organization-switcher/SwitchOrganization',
	{ args: { targetOrgId: Schema.String } },
	({ targetOrgId }) =>
		browserSwitchOrganization({ organizationId: targetOrgId }).pipe(
			Effect.tapError(({ cause: error }) =>
				Effect.sync(() => {
					logger.error('Failed to switch organization:', error)
					captureException(error instanceof Error ? error : new Error(String(error)), {
						tags: { action: 'switchOrganization' },
						extra: { targetOrgId },
					})
					toast.error('Failed to switch organization. Please try again.')
				}),
			),
			Effect.match({
				onSuccess: () => OrganizationSwitcherMessage.SucceededSwitchOrganization(),
				onFailure: () => OrganizationSwitcherMessage.FailedSwitchOrganization(),
			}),
		),
)

const destinationEffect = (destination: typeof Destination.Type) =>
	destination === '/settings/users' ? navigate({ to: destination, search: {} }) : navigate({ to: destination })

const GoToDestination = Command.make(
	'app/organization-switcher/GoToDestination',
	{ args: { destination: Destination } },
	({ destination }) => destinationEffect(destination).pipe(Effect.as(Component.noop)),
)

const SignOut = Command.make('app/organization-switcher/SignOut', {}, () =>
	Effect.sync(() => {
		Sentry.setUser(null)
		readBridge(AuthBridge).signOut({ returnTo: window.location.origin })
		return Component.noop
	}),
)

const authOf = (auth: ReturnType<typeof useAuth>): typeof AuthState.Type => ({
	isLoading: auth.isLoading,
	organizationId: auth.organizationId ?? null,
	isAdmin: auth.roles?.includes('admin') ?? false,
})

const sameAuth = (left: typeof AuthState.Type, right: typeof AuthState.Type) =>
	left.isLoading === right.isLoading && left.organizationId === right.organizationId && left.isAdmin === right.isAdmin

const authStream = () =>
	bridgeStream(AuthBridge).pipe(
		Stream.map(authOf),
		Stream.changesWith(sameAuth),
		Stream.map((auth) => OrganizationSwitcherMessage.ChangedAuth({ auth })),
	)

const organizationsStream = (isAuthLoading: boolean) =>
	apiQueryStream(({ queryClient }) =>
		queryClient.auth.user.organizations.list.queryOptions({
			enabled: !isAuthLoading,
			refetchInterval: 60_000, // Refresh every minute
			staleTime: 30_000, // Consider data stale after 30 seconds
		}),
	).pipe(
		Stream.map((result) =>
			OrganizationSwitcherMessage.ChangedOrganizations({
				organizations: (result.data?.organizations ?? []).map((org) => ({
					organizationId: org.organizationId,
					organizationName: org.organizationName,
					domain: org.domains?.[0],
				})),
				hasData: result.data !== undefined,
				isLoading: result.isLoading,
			}),
		),
	)

const invitationsStream = (isAuthLoading: boolean) =>
	apiQueryStream(({ queryClient }) =>
		queryClient.auth.user.invitations.list.queryOptions({
			enabled: !isAuthLoading,
			refetchInterval: 10_000, // Check more frequently for new invitations
		}),
	).pipe(
		Stream.map((result) =>
			OrganizationSwitcherMessage.ChangedInvitationCount({ count: result.data?.invitations?.length ?? 0 }),
		),
	)

const ACTION_CREATE = 'action:create-organization'
const ACTION_INVITATIONS = 'action:pending-invitations'
const ACTION_ACCESS_REQUESTS = 'action:access-requests'
const ACTION_USERS = 'action:users'
const ACTION_SIGN_OUT = 'action:sign-out'

const DESTINATION_OF_ACTION = new Map<string, typeof Destination.Type>([
	[ACTION_CREATE, '/auth/organizations/create'],
	[ACTION_INVITATIONS, '/auth/organizations/select'],
	[ACTION_ACCESS_REQUESTS, '/settings/access-requests'],
	[ACTION_USERS, '/settings/users'],
])

const OrganizationSwitcherModel = Schema.Struct({
	auth: AuthState,
	organizations: Schema.Array(Organization),
	hasOrganizationsData: Schema.Boolean,
	organizationsIsLoading: Schema.Boolean,
	invitationCount: Schema.Number,
	pendingAccessRequestCount: Schema.UndefinedOr(Schema.Number),
	isSwitching: Schema.Boolean,
})

type OrganizationSwitcherModel = typeof OrganizationSwitcherModel.Type

// The pending badge: nothing for no count (`if (!count) return null`).
const PendingAccessRequestBadge = <Msg>(
	h: Html.H<Msg>,
	input: { readonly count: number | undefined; readonly class?: string | undefined },
) => (input.count ? Badge(h, { variant: 'destructive', class: input.class }).children(String(input.count)) : undefined)

const itemsOf = (model: OrganizationSwitcherModel) => {
	const items = model.organizations.map((org) => ({
		value: org.organizationId,
		label: org.organizationName,
		disabled: model.isSwitching,
	}))
	items.push({ value: ACTION_CREATE, label: 'Create Organization', disabled: false })
	if (model.invitationCount > 0) {
		items.push({ value: ACTION_INVITATIONS, label: 'Pending Invitations', disabled: false })
	}
	if (model.auth.isAdmin) {
		items.push({ value: ACTION_ACCESS_REQUESTS, label: 'Manage access requests', disabled: false })
		items.push({ value: ACTION_USERS, label: 'Manage users', disabled: false })
	}
	items.push({ value: ACTION_SIGN_OUT, label: 'Sign Out', disabled: false })
	return items
}

// The administration section: a label, two items and a separator, for admins only.
const administrationItems = <Msg>(
	h: Html.H<Msg>,
	menu: DropdownMenuParts,
	isAdmin: boolean,
	pendingAccessRequestCount: number | undefined,
) => {
	if (!isAdmin) {
		return []
	}
	return [
		DropdownMenuLabel(h, {
			class: 'text-xs text-muted-foreground',
		}).children('Administration'),
		DropdownMenuItem(h, menu, {
			value: ACTION_ACCESS_REQUESTS,
			class: 'cursor-pointer gap-2',
			children: [
				h.span.class('flex-1').children('Manage access requests'),
				PendingAccessRequestBadge(h, {
					count: pendingAccessRequestCount,
					class: 'h-5 min-w-5 px-1',
				}),
			],
		}),
		DropdownMenuItem(h, menu, {
			value: ACTION_USERS,
			class: 'cursor-pointer gap-2',
			children: [h.span.class('flex-1').children('Manage users')],
		}),
		DropdownMenuSeparator(h, menu),
	]
}

// The organization menu: a ghost button with the active organization, its dropdown and a tooltip. Controlled:
// `OrganizationSwitcher(h, { props: { isOpen }, onEmit: { RequestedOpen: () => msg, RequestedClose: () => msg } })`.
export const OrganizationSwitcher = Html.component({
	name: 'OrganizationSwitcher',
	props: OrganizationSwitcherProps,
	model: OrganizationSwitcherModel,
	message: OrganizationSwitcherMessage,
	events: OrganizationSwitcherEvents,
}).make({
	init: () => ({
		auth: authOf(readBridge(AuthBridge)),
		organizations: [],
		hasOrganizationsData: false,
		organizationsIsLoading: true,
		invitationCount: 0,
		pendingAccessRequestCount: undefined,
		isSwitching: false,
	}),
	update: {
		ChangedAuth: ($, { auth }) => $.evolve({ auth }),
		ChangedOrganizations: ($, { organizations, hasData, isLoading }) =>
			$.evolve({ organizations, hasOrganizationsData: hasData, organizationsIsLoading: isLoading }),
		ChangedInvitationCount: ($, { count }) => $.evolve({ invitationCount: count }),
		ChangedPendingAccessRequestCount: ($, { count }) => $.evolve({ pendingAccessRequestCount: count }),
		RequestedOpenMenu: ($) => $.emit(OrganizationSwitcherEvents.RequestedOpen()),
		RequestedCloseMenu: ($) => $.emit(OrganizationSwitcherEvents.RequestedClose()),
		PickedMenuItem: ($, { value }) => {
			if (value === ACTION_SIGN_OUT) {
				return $.evolve({}).run(SignOut.make())
			}
			const destination = DESTINATION_OF_ACTION.get(value)
			if (destination !== undefined) {
				return $.evolve({})
					.emit(OrganizationSwitcherEvents.RequestedClose())
					.run(GoToDestination.make({ destination }))
			}
			if ($.model.isSwitching) {
				return $.model
			}
			if (value === $.model.auth.organizationId) {
				return $.emit(OrganizationSwitcherEvents.RequestedClose())
			}
			return $.evolve({ isSwitching: true }).run(SwitchOrganization.make({ targetOrgId: value }))
		},
		SucceededSwitchOrganization: ($) =>
			$.evolve({ isSwitching: false }).emit(OrganizationSwitcherEvents.RequestedClose()),
		FailedSwitchOrganization: ($) => $.evolve({ isSwitching: false }),
	},
	subscriptions: ({ model }) => [
		Subscription.make('organization-switcher-auth', authStream()),
		Subscription.make('organization-switcher-organizations', [model.auth.isLoading], ([isAuthLoading]) =>
			organizationsStream(isAuthLoading),
		),
		Subscription.make('organization-switcher-invitations', [model.auth.isLoading], ([isAuthLoading]) =>
			invitationsStream(isAuthLoading),
		),
		Subscription.make(
			'organization-switcher-pending-access-requests',
			[model.auth.isLoading, model.auth.isAdmin],
			([isLoading, isAdmin]) =>
				pendingAccessRequestCountStream({ isLoading, isAdmin }).pipe(
					Stream.map((result) =>
						OrganizationSwitcherMessage.ChangedPendingAccessRequestCount({ count: result.data?.count }),
					),
				),
		),
	],
	view: (h, model) => {
		const { auth, organizations } = model
		// Show loading state while fetching initial data
		if (auth.isLoading || (model.organizationsIsLoading && !model.hasOrganizationsData)) {
			return Button(h, { variant: 'ghost', size: 'icon', class: 'h-8 w-8' })
				.disabled(true)
				.children(SyncGridAnimation(h, { variant: 'snake', size: 'sm', speed: 120 }))
		}

		const activeOrganization = organizations.find((org) => org.organizationId === auth.organizationId)
		// Determine what to show in the trigger button
		const hasActiveOrg =
			auth.organizationId !== null && auth.organizationId !== '' && activeOrganization !== undefined
		const pendingAccessRequestCount = model.pendingAccessRequestCount

		return DropdownMenu(h, {
			props: { open: h.props.isOpen, align: 'end', items: itemsOf(model) },
			onEmit: {
				RequestedOpen: () => OrganizationSwitcherMessage.RequestedOpenMenu(),
				RequestedClose: () => OrganizationSwitcherMessage.RequestedCloseMenu(),
				Picked: ({ value }) => OrganizationSwitcherMessage.PickedMenuItem({ value }),
			},
			view: (menu) =>
				Tooltip(h, {
					props: {},
					view: (tooltip) =>
						h.div.class('flex flex-row items-center').children(
							DropdownMenuContent(h, menu, {
								class: 'w-[240px]',
								children: [
									DropdownMenuLabel(h, { class: 'text-xs text-muted-foreground' }).children(
										'Organizations',
									),

									// Organizations list
									...organizations.map((org) =>
										DropdownMenuItem(h, menu, {
											value: org.organizationId,
											class: cn('gap-2 cursor-pointer group'),
											children: [
												h.div.class(cn('flex items-center gap-2 flex-1 ')).children(
													org.domain
														? CompanyLogo(h, { domain: org.domain, class: 'h-4 w-4' })
														: Icon(h, 'Building2', Building2, {
																class: 'h-4 w-4 group-hover:text-background ',
															}),
													h.span.class('truncate').children(org.organizationName),
												),
											],
										}).key(org.organizationId),
									),

									// Show message if no organizations
									organizations.length === 0 &&
										h.div
											.class('px-2 py-1.5 text-sm text-muted-foreground')
											.children('No organizations found'),

									DropdownMenuSeparator(h, menu),

									// Create organization link
									DropdownMenuItem(h, menu, {
										value: ACTION_CREATE,
										class: 'gap-2 cursor-pointer group',
										children: [
											Icon(h, 'Plus', Plus, { class: 'h-4 w-4 group-hover:text-background' }),
											h.span.children('Create Organization'),
										],
									}),

									// Show invitations if any
									model.invitationCount > 0 &&
										DropdownMenuItem(h, menu, {
											value: ACTION_INVITATIONS,
											class: 'gap-2 cursor-pointer',
											children: [
												h.div.class('flex items-center gap-2 flex-1').children(
													Badge(h, {
														variant: 'destructive',
														class: 'h-5 px-1.5',
													}).children(String(model.invitationCount)),
													h.span.children(
														`Pending Invitation${model.invitationCount > 1 ? 's' : ''}`,
													),
												),
											],
										}),
									DropdownMenuSeparator(h, menu),
									...administrationItems(h, menu, auth.isAdmin, pendingAccessRequestCount),

									// Radix `asChild`: the item's classes are the div's, with the div's own after them.
									DropdownMenuItem(h, menu, {
										value: ACTION_SIGN_OUT,
										class: 'group cursor-pointer',
										children: [
											Icon(h, 'LogOut', LogOut, { class: 'size-4 group-hover:text-background' }),
											h.span.children('Sign Out'),
										],
									}).class('flex flex-row'),
								],
							}),
							TooltipTrigger(
								tooltip,
								DropdownMenuTrigger(
									menu,
									Button(h, { variant: 'ghost', size: 'sm', class: 'relative h-8 px-2 gap-2' }),
								),
							).children(
								h.div
									.class('flex items-center gap-2')
									.children(
										hasActiveOrg && activeOrganization.domain
											? CompanyLogo(h, { domain: activeOrganization.domain, class: 'h-4 w-4' })
											: Icon(h, 'Building2', Building2, { class: 'h-4 w-4' }),
										h.span
											.class('text-xs max-w-[300px] truncate')
											.children(
												hasActiveOrg
													? activeOrganization.organizationName
													: 'Select Organization',
											),
										Icon(h, 'ChevronsUpDown', ChevronsUpDown, { class: 'h-3 w-3 opacity-50' }),
									),
								model.isSwitching && SyncGridAnimation(h, { variant: 'snake', size: 'xs', speed: 120 }),
								PendingAccessRequestBadge(h, {
									count: auth.isAdmin ? pendingAccessRequestCount : undefined,
									class: 'absolute -right-2 -top-2 h-5 min-w-5 px-1 text-[10px]',
								}),
								TooltipContent(h, tooltip, {
									children: [
										h.p.children(hasActiveOrg ? 'Switch organizations' : 'Select organization'),
									],
								}),
							),
						),
				}),
		})
	},
})
