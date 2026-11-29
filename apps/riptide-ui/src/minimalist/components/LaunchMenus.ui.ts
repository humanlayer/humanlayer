import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { Folder, FolderGit2, Laptop, Plus, Server } from 'lucide'

import { navigate } from '@/effect-ui/router.ui'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '@/minimalist/components/Menu.ui'
import { usageSummary } from '@/minimalist/components/UsageBars'
import type { HostView } from '@/minimalist/lib/data'
import { hostViewsStream, projectsStream, recentSourceDirectoriesStream } from '@/minimalist/lib/data.ui'
import { basename, formatAgo, shortPath } from '@/minimalist/lib/format'
import type { Target } from '@/minimalist/lib/launch'

type Projects = Stream.Success<ReturnType<typeof projectsStream>>['data']

type HostsRead = { readonly hosts: HostView[]; readonly isReady: boolean }

const NO_DIRECTORIES: ReadonlyArray<string> = []

const MAX_DIRECTORIES = 8

const userIdStream = () =>
	browserAuthStream().pipe(
		Stream.map((auth) => auth.user?.id ?? null),
		Stream.changes,
	)

export const GoToAddProject = Command.make('app/minimalist/GoToAddProject', {}, () =>
	navigate({ to: '/settings/projects/new' }).pipe(Effect.as(Component.noop)),
)

/** A server for CLI daemons, a laptop for the desktop app. */
export const HostIcon = <Msg>(h: Html.H<Msg>, input: { readonly host: HostView | null }) =>
	input.host?.host.distribution === 'cli'
		? Icon(h, 'Server', Server, { class: 'i sm', strokeWidth: 1.6 })
		: Icon(h, 'Laptop', Laptop, { class: 'i sm', strokeWidth: 1.6 })

/**
 * The "Directories on <host>" part of a menu, as the children to spread into its body: the host's recent directories
 * and a field for any other path. The typed path is held by the menu, which stays mounted while it is closed, so a
 * half-typed path is still there when the menu opens again.
 */
const DirectoryItems = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly host: HostView | null
		readonly selected: string | null
		readonly directories: ReadonlyArray<string>
		readonly typedPath: string
		readonly onPick: (path: string) => Msg
		readonly onType: (value: string) => Msg
		readonly onSubmit: Msg
	},
) => [
	MenuLabel(h)
		.key('directories-label')
		.children(`Directories on ${input.host?.name ?? 'this host'}`),
	...input.directories.slice(0, MAX_DIRECTORIES).map((path) =>
		MenuItem(h, {
			icon: Icon(h, 'Folder', Folder, { class: 'i sm', strokeWidth: 1.6 }),
			label: basename(path),
			detail: shortPath(path),
			checked: input.selected === path,
			onSelect: input.onPick(path),
		}).key(`directory-${path}`),
	),
	MenuSeparator(h).key('directories-separator'),
	h.form
		.key('path-form')
		.class('path-form')
		.on('submit', () => input.onSubmit)
		.children(
			h.input
				.attrs({
					'aria-label': 'Directory path',
					placeholder: `Path on ${input.host?.name ?? 'the host'}, e.g. ~/code/app`,
				})
				.class('filter')
				.value(input.typedPath)
				.on('input', ({ value }) => input.onType(value)),
			h.button.attrs({ type: 'submit' }).class('btn').disabled(!input.typedPath.trim()).children('Use directory'),
		),
]

const MenuAnchorProps = {
	// The id of the element the menu hangs from, in place of the React `anchor` ref.
	anchorId: Schema.String,
	open: Schema.Boolean,
}

export const TargetMenuProps = Schema.Struct({
	...MenuAnchorProps,
	host: Schema.NullOr(opaque<HostView>()),
	target: Schema.NullOr(opaque<Target>()),
})

export const TargetMenuEvents = UiSchema.TaggedEnum({
	Picked: { target: opaque<Target>() },
	RequestedClose: {},
})

export const TargetMenuMessage = UiSchema.TaggedEnum({
	ChangedProjects: { projects: opaque<Projects>() },
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedDirectories: { directories: opaque<ReadonlyArray<string>>() },
	PickedProject: { projectId: Schema.String, name: Schema.String },
	PickedAddProject: {},
	PickedDirectory: { path: Schema.String },
	UpdatedTypedPath: { value: Schema.String },
	SubmittedTypedPath: {},
	RequestedCloseMenu: {},
})

/** Projects, then recent directories on the host, then a path to type. */
export const TargetMenu = Html.component({
	name: 'MinimalistTargetMenu',
	props: TargetMenuProps,
	model: Schema.Struct({
		projects: opaque<Projects>(),
		userId: Schema.NullOr(Schema.String),
		directories: opaque<ReadonlyArray<string>>(),
		typedPath: Schema.String,
	}),
	message: TargetMenuMessage,
	events: TargetMenuEvents,
}).make({
	init: () => ({ projects: undefined, userId: null, directories: NO_DIRECTORIES, typedPath: '' }),
	update: {
		ChangedProjects: ($, { projects }) => $.evolve({ projects }),
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedDirectories: ($, { directories }) => $.evolve({ directories }),
		PickedProject: ($, { projectId, name }) =>
			$.emit(TargetMenuEvents.Picked({ target: { kind: 'project', projectId, name } })).emit(
				TargetMenuEvents.RequestedClose(),
			),
		PickedAddProject: ($) => $.emit(TargetMenuEvents.RequestedClose()).run(GoToAddProject.make({})),
		PickedDirectory: ($, { path }) =>
			$.emit(TargetMenuEvents.Picked({ target: { kind: 'directory', path } })).emit(
				TargetMenuEvents.RequestedClose(),
			),
		UpdatedTypedPath: ($, { value }) => $.evolve({ typedPath: value }),
		SubmittedTypedPath: ($) => {
			const path = $.model.typedPath.trim()
			if (!path) {
				return $.model
			}
			return $.evolve({ typedPath: '' })
				.emit(TargetMenuEvents.Picked({ target: { kind: 'directory', path } }))
				.emit(TargetMenuEvents.RequestedClose())
		},
		RequestedCloseMenu: ($) => $.emit(TargetMenuEvents.RequestedClose()),
	},
	subscriptions: ({ props, model }) => [
		Subscription.make(
			'projects',
			projectsStream().pipe(Stream.map((query) => TargetMenuMessage.ChangedProjects({ projects: query.data }))),
		),
		// The directories are read only while the menu is open, as the React menu mounted them only then.
		props.open &&
			Subscription.make(
				'user',
				userIdStream().pipe(Stream.map((userId) => TargetMenuMessage.ChangedUserId({ userId }))),
			),
		props.open &&
			Subscription.make('directories', [props.host?.host.host_id ?? null, model.userId], ([hostId, userId]) =>
				recentSourceDirectoriesStream(hostId, userId).pipe(
					Stream.map((directories) => TargetMenuMessage.ChangedDirectories({ directories })),
				),
			),
	],
	view: (h, model) => {
		const { anchorId, open, host, target } = h.props
		const { projects, directories, typedPath } = model
		return Menu(h, {
			props: { anchorId, open, placement: 'above-start', width: 340 },
			onEmit: { RequestedClose: () => TargetMenuMessage.RequestedCloseMenu() },
			slots: {
				body: [
					projects && projects.length > 0 ? MenuLabel(h).key('projects-label').children('Projects') : null,
					...(projects ?? []).map((project) =>
						MenuItem(h, {
							icon: Icon(h, 'FolderGit2', FolderGit2, { class: 'i sm', strokeWidth: 1.6 }),
							label: project.name,
							detail: project.repositories.map((repository) => repository.repositoryIdentity).join(', '),
							checked: target?.kind === 'project' && target.projectId === project.id,
							onSelect: TargetMenuMessage.PickedProject({ projectId: project.id, name: project.name }),
						}).key(`project-${project.id}`),
					),
					MenuItem(h, {
						icon: Icon(h, 'Plus', Plus, { class: 'i sm', strokeWidth: 1.6 }),
						label: 'Add project…',
						onSelect: TargetMenuMessage.PickedAddProject(),
					}).key('add-project'),
					MenuSeparator(h).key('projects-separator'),
					...DirectoryItems(h, {
						host,
						selected: target?.kind === 'directory' ? target.path : null,
						directories,
						typedPath,
						onPick: (path) => TargetMenuMessage.PickedDirectory({ path }),
						onType: (value) => TargetMenuMessage.UpdatedTypedPath({ value }),
						onSubmit: TargetMenuMessage.SubmittedTypedPath(),
					}),
				],
			},
		})
	},
})

export const DirectoryMenuProps = Schema.Struct({
	...MenuAnchorProps,
	host: Schema.NullOr(opaque<HostView>()),
	selected: Schema.NullOr(Schema.String),
})

export const DirectoryMenuEvents = UiSchema.TaggedEnum({ Picked: { path: Schema.String }, RequestedClose: {} })

export const DirectoryMenuMessage = UiSchema.TaggedEnum({
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedDirectories: { directories: opaque<ReadonlyArray<string>>() },
	PickedDirectory: { path: Schema.String },
	UpdatedTypedPath: { value: Schema.String },
	SubmittedTypedPath: {},
	RequestedCloseMenu: {},
})

/** Recent directories on the host, then a path to type, for a session that needs a directory there. */
export const DirectoryMenu = Html.component({
	name: 'MinimalistDirectoryMenu',
	props: DirectoryMenuProps,
	model: Schema.Struct({
		userId: Schema.NullOr(Schema.String),
		directories: opaque<ReadonlyArray<string>>(),
		typedPath: Schema.String,
	}),
	message: DirectoryMenuMessage,
	events: DirectoryMenuEvents,
}).make({
	init: () => ({ userId: null, directories: NO_DIRECTORIES, typedPath: '' }),
	update: {
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedDirectories: ($, { directories }) => $.evolve({ directories }),
		PickedDirectory: ($, { path }) =>
			$.emit(DirectoryMenuEvents.Picked({ path })).emit(DirectoryMenuEvents.RequestedClose()),
		UpdatedTypedPath: ($, { value }) => $.evolve({ typedPath: value }),
		SubmittedTypedPath: ($) => {
			const path = $.model.typedPath.trim()
			if (!path) {
				return $.model
			}
			return $.evolve({ typedPath: '' })
				.emit(DirectoryMenuEvents.Picked({ path }))
				.emit(DirectoryMenuEvents.RequestedClose())
		},
		RequestedCloseMenu: ($) => $.emit(DirectoryMenuEvents.RequestedClose()),
	},
	subscriptions: ({ props, model }) => [
		// The directories are read only while the menu is open, as the React menu mounted them only then.
		props.open &&
			Subscription.make(
				'user',
				userIdStream().pipe(Stream.map((userId) => DirectoryMenuMessage.ChangedUserId({ userId }))),
			),
		props.open &&
			Subscription.make('directories', [props.host?.host.host_id ?? null, model.userId], ([hostId, userId]) =>
				recentSourceDirectoriesStream(hostId, userId).pipe(
					Stream.map((directories) => DirectoryMenuMessage.ChangedDirectories({ directories })),
				),
			),
	],
	view: (h, model) => {
		const { anchorId, open, host, selected } = h.props
		return Menu(h, {
			props: { anchorId, open, placement: 'above-start', width: 340 },
			onEmit: { RequestedClose: () => DirectoryMenuMessage.RequestedCloseMenu() },
			slots: {
				body: DirectoryItems(h, {
					host,
					selected,
					directories: model.directories,
					typedPath: model.typedPath,
					onPick: (path) => DirectoryMenuMessage.PickedDirectory({ path }),
					onType: (value) => DirectoryMenuMessage.UpdatedTypedPath({ value }),
					onSubmit: DirectoryMenuMessage.SubmittedTypedPath(),
				}),
			},
		})
	},
})

export const HostMenuProps = Schema.Struct({
	...MenuAnchorProps,
	selectedId: Schema.NullOr(Schema.String),
})

export const HostMenuEvents = UiSchema.TaggedEnum({ Picked: { hostId: Schema.String }, RequestedClose: {} })

export const HostMenuMessage = UiSchema.TaggedEnum({
	ChangedHosts: { read: opaque<HostsRead>() },
	PickedHost: { hostId: Schema.String },
	RequestedCloseMenu: {},
})

/** Every host with its status, version and usage. Offline hosts can't be picked. */
export const HostMenu = Html.component({
	name: 'MinimalistHostMenu',
	props: HostMenuProps,
	model: Schema.Struct({ hosts: opaque<HostsRead>() }),
	message: HostMenuMessage,
	events: HostMenuEvents,
}).make({
	init: () => ({ hosts: { hosts: [], isReady: false } }),
	update: {
		ChangedHosts: ($, { read }) => $.evolve({ hosts: read }),
		PickedHost: ($, { hostId }) => $.emit(HostMenuEvents.Picked({ hostId })).emit(HostMenuEvents.RequestedClose()),
		RequestedCloseMenu: ($) => $.emit(HostMenuEvents.RequestedClose()),
	},
	subscriptions: () => [
		Subscription.make(
			'hosts',
			hostViewsStream().pipe(Stream.map((read) => HostMenuMessage.ChangedHosts({ read }))),
		),
	],
	view: (h, model) => {
		const { anchorId, open, selectedId } = h.props
		const { hosts, isReady } = model.hosts
		return Menu(h, {
			props: { anchorId, open, placement: 'above-start', width: 320 },
			onEmit: { RequestedClose: () => HostMenuMessage.RequestedCloseMenu() },
			slots: {
				body: [
					MenuLabel(h).key('label').children('Run on'),
					isReady && hosts.length === 0
						? h.div.key('empty').class('empty').children('No hosts yet. Start a daemon to add one.')
						: null,
					...hosts.map((entry) =>
						MenuItem(h, {
							icon: HostIcon(h, { host: entry }),
							label: [
								entry.name,
								' ',
								h.span
									.class(`badge host-state ${entry.online ? 'ok' : ''}`)
									.children(entry.online ? 'Online' : 'Offline'),
							],
							detail: [
								entry.local ? 'This computer' : null,
								entry.host.distribution === 'cli' ? 'CLI' : 'Desktop app',
								entry.host.daemon_version,
								entry.online
									? usageSummary(entry.host.coding_agent_usage_limits?.claude)
									: `last seen ${formatAgo(entry.lastSeen)}`,
							]
								.filter(Boolean)
								.join(' · '),
							checked: selectedId === entry.host.host_id,
							disabled: !entry.online,
							onSelect: HostMenuMessage.PickedHost({ hostId: entry.host.host_id }),
						}).key(`host-${entry.host.host_id}`),
					),
				],
			},
		})
	},
})
