import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from '@humanlayer/ui/components/dropdown-menu.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import * as Sentry from '@sentry/react'
import { Effect, Schema, Stream } from 'effect'
import { Building2, ChevronsUpDown, LogOut, Mail, Plus } from 'lucide'
import { toast } from 'sonner'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { apiQueryStream } from '@/effect-ui/query.ui'
import { navigate } from '@/effect-ui/router.ui'
import { switchOrganization } from '@/hooks/useSwitchOrganization.ui'

const Organization = Schema.Struct({ organizationId: Schema.String, organizationName: Schema.String })

const Destination = Schema.Literals(['/organizations/join', '/organizations/create'])

const ACTION_INVITATIONS = 'action:pending-invitations'
const ACTION_CREATE = 'action:create-organization'
const ACTION_SIGN_OUT = 'action:sign-out'

const DESTINATION_OF_ACTION = new Map<string, typeof Destination.Type>([
	[ACTION_INVITATIONS, '/organizations/join'],
	[ACTION_CREATE, '/organizations/create'],
])

const OrganizationSwitcherMessage = UiSchema.TaggedEnum({
	ChangedOrganizationId: { organizationId: Schema.NullOr(Schema.String) },
	ChangedOrganizations: { organizations: Schema.Array(Organization), isLoading: Schema.Boolean },
	ChangedInvitationCount: { count: Schema.Number },
	PickedMenuItem: { value: Schema.String },
	FinishedSwitch: {},
})

const OrganizationSwitcherModel = Schema.Struct({
	organizationId: Schema.NullOr(Schema.String),
	organizations: Schema.Array(Organization),
	// `orgsQuery.isLoading`.
	organizationsLoading: Schema.Boolean,
	invitationCount: Schema.Number,
	switching: Schema.Boolean,
})

// `handleSwitch`: the failure toast stays in the command, the flag resets in the message.
const SwitchToOrganization = Command.make(
	'cloud/organization-switcher/SwitchToOrganization',
	{ args: { orgId: Schema.String } },
	({ orgId }) =>
		switchOrganization({ organizationId: orgId }).pipe(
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
				onSuccess: () => OrganizationSwitcherMessage.FinishedSwitch(),
				onFailure: () => OrganizationSwitcherMessage.FinishedSwitch(),
			}),
		),
)

const GoToDestination = Command.make(
	'cloud/organization-switcher/GoToDestination',
	{ args: { destination: Destination } },
	({ destination }) => navigate({ to: destination }).pipe(Effect.as(Component.noop)),
)

const SignOut = Command.make('cloud/organization-switcher/SignOut', {}, () =>
	Effect.sync(() => {
		readBridge(AuthBridge).signOut({ returnTo: window.location.origin })
		return Component.noop
	}),
)

const itemsOf = (model: typeof OrganizationSwitcherModel.Type) => {
	const items = model.organizations.map((org) => ({
		value: org.organizationId,
		label: org.organizationName,
		disabled: model.switching,
	}))
	if (model.invitationCount > 0) {
		items.push({ value: ACTION_INVITATIONS, label: 'View pending invitations', disabled: false })
	}
	items.push({ value: ACTION_CREATE, label: 'Create Organization', disabled: false })
	items.push({ value: ACTION_SIGN_OUT, label: 'Sign Out', disabled: false })
	return items
}

// The organization menu in the footer: `OrganizationSwitcher(h, { key? })`. The popup is drawn in place before the trigger,
// so it and the trigger sit in one `contents` element, as the other ports with a menu do.
export const OrganizationSwitcher = Html.component({
	name: 'OrganizationSwitcher',
	model: OrganizationSwitcherModel,
	message: OrganizationSwitcherMessage,
}).make({
	init: () => ({
		organizationId: readBridge(AuthBridge).organizationId ?? null,
		organizations: [],
		organizationsLoading: true,
		invitationCount: 0,
		switching: false,
	}),
	update: {
		ChangedOrganizationId: ($, { organizationId }) => $.evolve({ organizationId }),
		ChangedOrganizations: ($, { organizations, isLoading }) =>
			$.evolve({ organizations, organizationsLoading: isLoading }),
		ChangedInvitationCount: ($, { count }) => $.evolve({ invitationCount: count }),
		PickedMenuItem: ($, { value }) => {
			if (value === ACTION_SIGN_OUT) {
				return $.evolve({}).run(SignOut.make())
			}
			const destination = DESTINATION_OF_ACTION.get(value)
			if (destination !== undefined) {
				return $.evolve({}).run(GoToDestination.make({ destination }))
			}
			if ($.model.switching || value === $.model.organizationId) {
				return $.model
			}
			return $.evolve({ switching: true }).run(SwitchToOrganization.make({ orgId: value }))
		},
		FinishedSwitch: ($) => $.evolve({ switching: false }),
	},
	subscriptions: () => [
		Subscription.make(
			'organization-switcher-auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => auth.organizationId ?? null),
				Stream.changes,
				Stream.map((organizationId) => OrganizationSwitcherMessage.ChangedOrganizationId({ organizationId })),
			),
		),
		Subscription.make(
			'organization-switcher-organizations',
			apiQueryStream(({ queryClient }) =>
				queryClient.auth.user.organizations.list.queryOptions({
					input: {},
					refetchInterval: 60_000,
					staleTime: 30_000,
				}),
			).pipe(
				Stream.map((result) =>
					OrganizationSwitcherMessage.ChangedOrganizations({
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
			'organization-switcher-invitations',
			apiQueryStream(({ queryClient }) =>
				queryClient.auth.user.invitations.list.queryOptions({
					input: {},
					refetchInterval: 60_000,
					staleTime: 30_000,
				}),
			).pipe(
				Stream.map((result) =>
					OrganizationSwitcherMessage.ChangedInvitationCount({
						count: (result.data?.invitations ?? []).length,
					}),
				),
			),
		),
	],
	view: (h, model) => {
		const activeOrg = model.organizations.find((org) => org.organizationId === model.organizationId)
		const pendingInvitationCount = model.invitationCount

		return DropdownMenu(h, {
			props: { align: 'end', items: itemsOf(model) },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => undefined,
				Picked: ({ value }) => OrganizationSwitcherMessage.PickedMenuItem({ value }),
			},
			view: (menu) =>
				h.div.class('contents').children(
					DropdownMenuContent(h, menu, {
						class: 'min-w-[240px] w-fit',
						children: [
							DropdownMenuLabel(h, { class: 'text-xs text-muted-foreground' }).children('Organizations'),

							...model.organizations.map((org) =>
								DropdownMenuItem(h, menu, {
									value: org.organizationId,
									class: 'cursor-pointer',
									children: [
										Icon(h, 'Building2', Building2, { class: 'h-4 w-4 mr-2' }),
										h.span.class('truncate').children(org.organizationName),
									],
								}).key(org.organizationId),
							),

							pendingInvitationCount > 0
								? DropdownMenuSeparator(h, menu).key('separator-invitations')
								: null,
							pendingInvitationCount > 0
								? DropdownMenuItem(h, menu, {
										value: ACTION_INVITATIONS,
										children: [
											Icon(h, 'Mail', Mail, { class: 'h-4 w-4 mr-2' }),
											`View ${pendingInvitationCount} pending invitation${pendingInvitationCount !== 1 ? 's' : ''}`,
										],
									}).key('invitations')
								: null,

							DropdownMenuSeparator(h, menu).key('separator-create'),

							DropdownMenuItem(h, menu, {
								value: ACTION_CREATE,
								class: 'cursor-pointer',
								children: [Icon(h, 'Plus', Plus, { class: 'h-4 w-4 mr-2' }), 'Create Organization'],
							}).key('create'),

							DropdownMenuSeparator(h, menu).key('separator-sign-out'),

							DropdownMenuItem(h, menu, {
								value: ACTION_SIGN_OUT,
								class: 'cursor-pointer',
								children: [Icon(h, 'LogOut', LogOut, { class: 'h-4 w-4 mr-2' }), 'Sign Out'],
							}).key('sign-out'),
						],
					}),
					DropdownMenuTrigger(
						menu,
						Button(h, { variant: 'ghost', size: 'sm', class: 'relative gap-2 h-8' }),
					).children(
						Icon(h, 'Building2', Building2, { class: 'h-4 w-4' }),
						model.organizationsLoading
							? SyncGridAnimation(h, { variant: 'snake', size: 'xs', speed: 120 })
							: h.span
									.class('text-xs max-w-[200px] truncate')
									.children(activeOrg?.organizationName || 'Select Organization'),
						Icon(h, 'ChevronsUpDown', ChevronsUpDown, { class: 'h-3 w-3 opacity-50' }),
						model.switching ? SyncGridAnimation(h, { variant: 'snake', size: 'xs', speed: 120 }) : null,
						pendingInvitationCount > 0
							? Badge(h, {
									class: 'absolute bg-destructive text-background animate-bounce size-5 -top-2 -right-2 text-xs flex items-center justify-center p-0',
								}).children(String(pendingInvitationCount))
							: null,
					),
				),
		})
	},
})
