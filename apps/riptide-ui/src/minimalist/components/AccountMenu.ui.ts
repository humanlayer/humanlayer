import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { Archive, Building2, LogOut, Settings } from 'lucide'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { apiQueryStream } from '@/effect-ui/query.ui'
import { navigate } from '@/effect-ui/router.ui'
import type { useBrowserAuth } from '@/hooks/use-browser-auth'
import { browserAuthStream, browserSwitchOrganization } from '@/hooks/use-browser-auth.ui'
import { WiredUserAvatar } from '@/minimalist/components/Avatar.ui'
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '@/minimalist/components/Menu.ui'
import { UsageBars } from '@/minimalist/components/UsageBars.ui'
import type { HostView } from '@/minimalist/lib/data'
import { hostViewsStream } from '@/minimalist/lib/data.ui'
import { shortcutHint } from '@/minimalist/lib/shortcuts'

type AuthUser = ReturnType<typeof useBrowserAuth>['user']

type Organization = { readonly organizationId: string; readonly organizationName: string }

type HostsRead = { readonly hosts: HostView[]; readonly isReady: boolean }

const NO_ORGANIZATIONS: ReadonlyArray<Organization> = []

const SettingsPage = Schema.Literals(['/settings/general', '/settings/archived'])

export const AccountMenuEvents = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })

export const AccountMenuMessage = UiSchema.TaggedEnum({
	ChangedAuth: { user: opaque<AuthUser>(), organizationId: Schema.NullOr(Schema.String) },
	ChangedHosts: { read: opaque<HostsRead>() },
	ChangedOrganizations: { organizations: opaque<ReadonlyArray<Organization>>() },
	ClickedAccount: {},
	RequestedCloseMenu: {},
	PickedSettingsPage: { to: SettingsPage },
	PickedOrganization: { organizationId: Schema.String, organizationName: Schema.String },
	PickedSignOut: {},
	FailedSwitchOrganization: { organizationName: Schema.String },
})

export const GoToSettingsPage = Command.make(
	'app/minimalist/GoToSettingsPage',
	{ args: { to: SettingsPage } },
	({ to }) => navigate({ to }).pipe(Effect.as(Component.noop)),
)

export const SwitchOrganization = Command.make(
	'app/minimalist/SwitchOrganization',
	{ args: { organizationId: Schema.String, organizationName: Schema.String } },
	({ organizationId, organizationName }) =>
		browserSwitchOrganization({ organizationId }).pipe(
			Effect.match({
				onSuccess: () => Component.noop,
				onFailure: () => AccountMenuMessage.FailedSwitchOrganization({ organizationName }),
			}),
		),
)

export const SignOut = Command.make('app/minimalist/SignOut', {}, () =>
	Effect.sync(() => {
		readBridge(AuthBridge).signOut({ returnTo: window.location.origin })
		return Component.noop
	}),
)

/** The sidebar's footer: who you are and which host is online; its menu has usage, settings and organizations. */
export const AccountMenu = Html.component({
	name: 'MinimalistAccountMenu',
	props: Schema.Struct({}),
	model: Schema.Struct({
		open: Schema.Boolean,
		user: opaque<AuthUser>(),
		organizationId: Schema.NullOr(Schema.String),
		hosts: opaque<HostsRead>(),
		organizations: opaque<ReadonlyArray<Organization>>(),
	}),
	message: AccountMenuMessage,
	events: AccountMenuEvents,
}).make({
	init: () => ({
		open: false,
		user: null,
		organizationId: null,
		hosts: { hosts: [], isReady: false },
		organizations: NO_ORGANIZATIONS,
	}),
	update: {
		ChangedAuth: ($, { user, organizationId }) => $.evolve({ user, organizationId }),
		ChangedHosts: ($, { read }) => $.evolve({ hosts: read }),
		ChangedOrganizations: ($, { organizations }) => $.evolve({ organizations }),
		ClickedAccount: ($) => $.evolve({ open: true }),
		RequestedCloseMenu: ($) => $.evolve({ open: false }),
		PickedSettingsPage: ($, { to }) => $.evolve({ open: false }).run(GoToSettingsPage.make({ to })),
		PickedOrganization: ($, { organizationId, organizationName }) => {
			const closed = $.evolve({ open: false })
			return organizationId === $.model.organizationId
				? closed
				: closed.run(SwitchOrganization.make({ organizationId, organizationName }))
		},
		PickedSignOut: ($) => $.run(SignOut.make({})),
		FailedSwitchOrganization: ($, { organizationName }) =>
			$.emit(AccountMenuEvents.RequestedToast({ text: `Could not switch to ${organizationName}. Try again.` })),
	},
	subscriptions: () => [
		Subscription.make(
			'auth',
			browserAuthStream().pipe(
				Stream.map((auth) =>
					AccountMenuMessage.ChangedAuth({ user: auth.user, organizationId: auth.organizationId ?? null }),
				),
			),
		),
		Subscription.make(
			'hosts',
			hostViewsStream().pipe(Stream.map((read) => AccountMenuMessage.ChangedHosts({ read }))),
		),
		Subscription.make(
			'organizations',
			apiQueryStream(({ queryClient: orpc }) => ({
				...orpc.auth.user.organizations.list.queryOptions(),
				staleTime: 60_000,
			})).pipe(
				Stream.map((query) => query.data?.organizations ?? NO_ORGANIZATIONS),
				Stream.changes,
				Stream.map((organizations) => AccountMenuMessage.ChangedOrganizations({ organizations })),
			),
		),
	],
	view: (h, model) => {
		const { open, user, organizationId, hosts, organizations } = model
		const anchorId = h.id('account-menu')
		const onlineHost = hosts.hosts.find((host) => host.online)
		const usageHost = onlineHost ?? hosts.hosts[0]
		const organizationItems =
			organizations.length > 1
				? organizations.map((org) =>
						MenuItem(h, {
							icon: Icon(h, 'Building2', Building2, { class: 'i sm', strokeWidth: 1.6 }),
							label: org.organizationName,
							checked: org.organizationId === organizationId,
							onSelect: AccountMenuMessage.PickedOrganization({
								organizationId: org.organizationId,
								organizationName: org.organizationName,
							}),
						}).key(`organization-${org.organizationId}`),
					)
				: []
		// The wrapper is `display: contents`: React drew the button and its menu as siblings, and a component's view is one node.
		return h.div.style({ display: 'contents' }).children(
			h.button
				.attrs({ type: 'button', id: anchorId })
				.class('me')
				.on('click', AccountMenuMessage.ClickedAccount())
				.children(
					user ? WiredUserAvatar(h, { props: { userId: user.id } }) : null,
					h.span.class('ell').children(user?.firstName ?? user?.email),
					hosts.isReady
						? h.span
								.class('host-chip')
								.children(
									h.span.class(`dot ${onlineHost ? 'ok' : 'off'}`),
									onlineHost ? onlineHost.name : 'No host online',
								)
						: null,
				),
			Menu(h, {
				props: { anchorId, open, placement: 'above-start', width: 260 },
				onEmit: { RequestedClose: () => AccountMenuMessage.RequestedCloseMenu() },
				slots: {
					body: [
						usageHost ? MenuLabel(h).key('usage-label').children(`Usage on ${usageHost.name}`) : null,
						usageHost
							? UsageBars(h, { limits: usageHost.host.coding_agent_usage_limits?.claude }).key('usage')
							: null,
						usageHost ? MenuSeparator(h).key('usage-separator') : null,
						MenuItem(h, {
							icon: Icon(h, 'Settings', Settings, { class: 'i sm', strokeWidth: 1.6 }),
							label: 'Settings',
							kbd: shortcutHint('settings'),
							onSelect: AccountMenuMessage.PickedSettingsPage({ to: '/settings/general' }),
						}).key('settings'),
						MenuItem(h, {
							icon: Icon(h, 'Archive', Archive, { class: 'i sm', strokeWidth: 1.6 }),
							label: 'Archived',
							onSelect: AccountMenuMessage.PickedSettingsPage({ to: '/settings/archived' }),
						}).key('archived'),
						organizations.length > 1 ? MenuSeparator(h).key('organizations-separator') : null,
						organizations.length > 1
							? MenuLabel(h).key('organizations-label').children('Organizations')
							: null,
						...organizationItems,
						MenuSeparator(h).key('sign-out-separator'),
						MenuItem(h, {
							icon: Icon(h, 'LogOut', LogOut, { class: 'i sm', strokeWidth: 1.6 }),
							label: 'Sign out',
							onSelect: AccountMenuMessage.PickedSignOut(),
						}).key('sign-out'),
					],
				},
			}),
		)
	},
})
