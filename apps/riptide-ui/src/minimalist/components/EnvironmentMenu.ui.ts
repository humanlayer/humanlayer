import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Session } from '@humanlayer/db/tables/sessions'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import { Copy, FolderGit2, GitBranch, Laptop, Server, SquareArrowOutUpRight } from 'lucide'

import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { openInEditor } from '@/integrations/desktop/editor'
import { EDITOR_OPTIONS } from '@/lib/preferences'
import { isElectron, isTauri } from '@/lib/utils'
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '@/minimalist/components/Menu.ui'
import { type HostView, taskBranch } from '@/minimalist/lib/data'
import { onlineHostsStream, taskRowStream } from '@/minimalist/lib/data.ui'
import { basename, formatAgo, shortPath } from '@/minimalist/lib/format'

type Editor = ReturnType<typeof useSettingsStore.getState>['defaultEditor']

const COPY_DONE = 'Path copied'
const COPY_FAILURE = 'Could not copy the path. Select it in this menu and copy it by hand.'

export const EnvironmentMenuProps = Schema.Struct({
	session: opaque<Session>(),
	host: Schema.NullOr(opaque<HostView>()),
})
export type EnvironmentMenuProps = typeof EnvironmentMenuProps.Type

export const EnvironmentMenuEvents = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })

export const EnvironmentMenuMessage = UiSchema.TaggedEnum({
	ChangedEditor: { editor: opaque<Editor>() },
	ChangedBranch: { branch: Schema.NullOr(Schema.String) },
	ChangedHostsReady: { ready: Schema.Boolean },
	ClickedChip: {},
	RequestedCloseMenu: {},
	PickedOpenInEditor: {},
	PickedCopyPath: {},
	FailedOpenInEditor: {},
	SucceededCopyPath: {},
	FailedCopyPath: {},
})

const editorLabelOf = (editor: Editor): string =>
	editor === 'system'
		? 'your editor'
		: (EDITOR_OPTIONS.find((option) => option.value === editor)?.label ?? 'your editor')

export const OpenInEditor = Command.make(
	'app/minimalist/OpenInEditor',
	{ args: { path: Schema.String, editor: opaque<Editor>() } },
	({ path, editor }) =>
		Effect.tryPromise(() => openInEditor({ path, editor: editor === 'system' ? null : editor })).pipe(
			Effect.match({
				onSuccess: () => Component.noop,
				onFailure: () => EnvironmentMenuMessage.FailedOpenInEditor(),
			}),
		),
)

export const CopyPath = Command.make('app/minimalist/CopyPath', { args: { path: Schema.String } }, ({ path }) =>
	Effect.tryPromise(() => navigator.clipboard.writeText(path)).pipe(
		Effect.match({
			onSuccess: () => EnvironmentMenuMessage.SucceededCopyPath(),
			onFailure: () => EnvironmentMenuMessage.FailedCopyPath(),
		}),
	),
)

/** The line under the host's name in the menu. */
export const hostStatus = (host: HostView | null, loading: boolean): string => {
	if (host) {
		return host.online ? 'Online' : `Offline, last seen ${formatAgo(host.lastSeen)}`
	}
	return loading ? 'Checking…' : 'This host is not connected to your account'
}

type HostState = 'loading' | 'online' | 'offline'

const hostStateOf = (host: HostView | null, hostsReady: boolean): HostState => {
	if (!host && !hostsReady) {
		return 'loading'
	}
	return host?.online ? 'online' : 'offline'
}

const hostNameOf = (host: HostView | null, state: HostState): string =>
	host?.name ?? (state === 'loading' ? 'Host' : 'Unknown host')

/**
 * Where the session runs, as one quiet chip: host and branch. The directory and
 * editor actions sit behind it, since you only need them when you want the files.
 */
export const EnvironmentMenu = Html.component({
	name: 'MinimalistEnvironmentMenu',
	props: EnvironmentMenuProps,
	model: Schema.Struct({
		open: Schema.Boolean,
		editor: opaque<Editor>(),
		branch: Schema.NullOr(Schema.String),
		hostsReady: Schema.Boolean,
	}),
	message: EnvironmentMenuMessage,
	events: EnvironmentMenuEvents,
}).make({
	init: () => ({ open: false, editor: useSettingsStore.getState().defaultEditor, branch: null, hostsReady: false }),
	update: {
		ChangedEditor: ($, { editor }) => $.evolve({ editor }),
		ChangedBranch: ($, { branch }) => $.evolve({ branch }),
		ChangedHostsReady: ($, { ready }) => $.evolve({ hostsReady: ready }),
		ClickedChip: ($) => $.evolve({ open: true }),
		RequestedCloseMenu: ($) => $.evolve({ open: false }),
		PickedOpenInEditor: ($) =>
			$.evolve({ open: false }).run(
				OpenInEditor.make({ path: $.props.session.working_directory, editor: $.model.editor }),
			),
		PickedCopyPath: ($) =>
			$.evolve({ open: false }).run(CopyPath.make({ path: $.props.session.working_directory })),
		FailedOpenInEditor: ($) =>
			$.emit(
				EnvironmentMenuEvents.RequestedToast({
					text: `Could not open the folder in ${editorLabelOf($.model.editor)}. Check that it is installed and the folder still exists.`,
				}),
			),
		SucceededCopyPath: ($) => $.emit(EnvironmentMenuEvents.RequestedToast({ text: COPY_DONE })),
		FailedCopyPath: ($) => $.emit(EnvironmentMenuEvents.RequestedToast({ text: COPY_FAILURE })),
	},
	subscriptions: ({ props }) => [
		Subscription.make(
			'editor',
			zustandStream(useSettingsStore, (state) => state.defaultEditor).pipe(
				Stream.map((editor) => EnvironmentMenuMessage.ChangedEditor({ editor })),
			),
		),
		Subscription.make('branch', [props.session.task_id ?? null], ([taskId]) =>
			taskRowStream(taskId).pipe(
				Stream.map((read) => taskBranch(read.data?.[0] ?? null)),
				Stream.changes,
				Stream.map((branch) => EnvironmentMenuMessage.ChangedBranch({ branch })),
			),
		),
		// Hosts can load after the thread; until they do, the chip claims neither online nor offline.
		Subscription.make(
			'hosts-ready',
			onlineHostsStream().pipe(
				Stream.map((read) => read.isReady),
				Stream.changes,
				Stream.map((ready) => EnvironmentMenuMessage.ChangedHostsReady({ ready })),
			),
		),
	],
	view: (h, model) => {
		const { session, host } = h.props
		const { open, editor, branch, hostsReady } = model
		const state = hostStateOf(host, hostsReady)
		const online = host?.online ?? false
		const hostName = hostNameOf(host, state)
		const hostIcon =
			host?.host.distribution === 'cli' ? (['Server', Server] as const) : (['Laptop', Laptop] as const)
		const editorLabel = editorLabelOf(editor)
		const desktop = isElectron() || isTauri()
		const anchorId = h.id('environment-chip')
		const directory = basename(session.working_directory)
		// The wrapper is `display: contents`: React drew the chip and its menu as siblings, and a component's view is one node.
		return h.div.style({ display: 'contents' }).children(
			h.button
				.attrs({
					type: 'button',
					id: anchorId,
					'aria-label': `Environment: ${hostName}${state === 'loading' ? '' : `, ${state}`}`,
					title: state === 'offline' ? `${hostName} is offline` : session.working_directory,
				})
				.class(`env-chip${state === 'offline' ? ' offline' : ''}`)
				.on('click', EnvironmentMenuMessage.ClickedChip())
				.children(
					h.span
						.class('env-host')
						.children(
							Icon(h, hostIcon[0], hostIcon[1], { class: 'i sm', strokeWidth: 1.6 }),
							state === 'loading' ? null : h.span.class(`dot ${online ? 'on' : 'off'}`),
						),
					h.span.class('label host-name').children(hostName),
					h.span.class('label host-name dim').children('·'),
					branch
						? Icon(h, 'GitBranch', GitBranch, { class: 'i sm label', strokeWidth: 1.6 })
						: Icon(h, 'FolderGit2', FolderGit2, { class: 'i sm label', strokeWidth: 1.6 }),
					h.span.class('label mono').children(branch ?? directory),
				),
			Menu(h, {
				props: { anchorId, open, placement: 'below-end', width: 320 },
				onEmit: { RequestedClose: () => EnvironmentMenuMessage.RequestedCloseMenu() },
				slots: {
					body: [
						MenuLabel(h).key('label').children('Runs on'),
						h.div
							.key('host')
							.class('env-row')
							.children(
								Icon(h, hostIcon[0], hostIcon[1], { class: 'i sm', strokeWidth: 1.6 }),
								h.div.children(
									h.div.children(hostName),
									h.div.class('d').children(hostStatus(host, state === 'loading')),
								),
							),
						branch
							? h.div
									.key('branch')
									.class('env-row')
									.children(
										Icon(h, 'GitBranch', GitBranch, { class: 'i sm', strokeWidth: 1.6 }),
										h.div.class('mono ell').children(branch),
									)
							: null,
						h.div
							.key('directory')
							.class('env-row')
							.children(
								Icon(h, 'FolderGit2', FolderGit2, { class: 'i sm', strokeWidth: 1.6 }),
								h.div
									.class('lines')
									.children(
										h.div.class('ell').children(directory),
										h.div
											.class('d mono')
											.attr('title', session.working_directory)
											.children(shortPath(session.working_directory, 44)),
									),
							),
						MenuSeparator(h).key('separator'),
						desktop
							? MenuItem(h, {
									icon: Icon(h, 'SquareArrowOutUpRight', SquareArrowOutUpRight, {
										class: 'i sm',
										strokeWidth: 1.6,
									}),
									label: `Open in ${editorLabel}`,
									onSelect: EnvironmentMenuMessage.PickedOpenInEditor(),
								}).key('open-in-editor')
							: null,
						MenuItem(h, {
							icon: Icon(h, 'Copy', Copy, { class: 'i sm', strokeWidth: 1.6 }),
							label: 'Copy path',
							onSelect: EnvironmentMenuMessage.PickedCopyPath(),
						}).key('copy-path'),
					],
				},
			}),
		)
	},
})
