import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	CommandDialog,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	CommandShortcut,
} from '@humanlayer/ui/components/command.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { renderSessionStatusIndicator, UnreadBullet } from '@humanlayer/ui/components/sidebar/status-indicators.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { MountReact } from '@humanlayer/ui/effect-ui/react-mount'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import {
	and,
	eq,
	ilike,
	type InferResultType,
	type InitialQueryBuilder,
	not,
	or,
	type QueryBuilder,
} from '@tanstack/db'
import { Effect, Schema, Stream } from 'effect'
import {
	AppWindow,
	Archive,
	Bot,
	FileText,
	FolderArchive,
	FolderKanban,
	FolderPlus,
	Keyboard,
	LayoutTemplate,
	List,
	Plus,
	RefreshCw,
	Settings,
} from 'lucide'
import type { IconNode } from 'lucide'
import { createElement } from 'react'

import type { SyncContextValue } from '@/components/providers/SyncProvider.ui'
import type { TableSession } from '@/components/session-table/types'
import { DEFAULT_SETTINGS_SECTION, SETTINGS_SECTION_PATHS } from '@/components/settings/settings-sections'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { navigate, pathParamStream } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { type CommandPaletteAction, useCommandPaletteStore } from '@/hooks/stores/commandPaletteStore'
import { useHotkeyHelpStore } from '@/hooks/stores/hotkeyHelpStore'
import { useUnreadStore } from '@/hooks/stores/unreadStore'
import { toggleMinimalistLayout } from '@/hooks/use-minimalist-layout.ui'
import { hotkeysCatalog, type ShortcutDisplay, type ShortcutKeys, shortcutPlatform } from '@/hotkeysCatalog'
import { openNewWindow } from '@/integrations/desktop/window'
import { NAVIGATION_PAGE_METADATA } from '@/lib/navigation-page-metadata'
import { isElectron } from '@/lib/utils'
import { toTableSession } from '@/utils/session-transforms'

// Every palette row gets the focus treatment used by the session table: a soft tint and a 2px
// accent bar on the left, instead of cmdk's default full-contrast flip. These are scoped to the
// dialog so the comboboxes that share CommandItem keep the default styling.
export const PALETTE_ITEM_STYLES = [
	'[&_[data-slot=command-item]]:rounded-none',
	'[&_[data-slot=command-item]]:border-l-2',
	'[&_[data-slot=command-item]]:border-l-transparent',
	'[&_[data-slot=command-item][data-selected=true]]:border-l-[var(--terminal-accent)]',
	'[&_[data-slot=command-item][data-selected=true]]:bg-accent/10',
	'[&_[data-slot=command-item][data-selected=true]]:text-foreground',
	"[&_[data-slot=command-item][data-selected=true]_svg:not([class*='text-'])]:text-muted-foreground",
].join(' ')

export function buildTaskCommandValue(task: { id: string }) {
	return task.id
}

export function buildTaskCommandKeywords(task: { name: string | null | undefined }) {
	return [task.name ?? '']
}

export function buildSessionCommandValue(session: { id: string }) {
	return session.id
}

export function buildSessionCommandKeywords(session: {
	title?: string
	summary?: string
	taskName?: string
	workingDirectory?: string
	model?: string
}) {
	return [
		session.title ?? '',
		session.summary ?? '',
		session.taskName ?? '',
		session.workingDirectory ?? '',
		session.model ?? '',
	]
}

type RowOf<Q> =
	Q extends QueryBuilder<infer C> ? (InferResultType<C> extends ReadonlyArray<infer R> ? R : never) : never

const recentSessionsQuery = (
	q: InitialQueryBuilder,
	sync: SyncContextValue,
	userId: string,
	currentSessionId: string | null,
) => {
	let query = q
		.from({ sessions: sync.sessionsCollection })
		.leftJoin({ tasks: sync.tasksCollection }, ({ sessions, tasks }) => eq(sessions.task_id, tasks.id))
		.where(({ sessions }) =>
			and(
				eq(sessions.resource_owner_user_id, userId),
				not(eq(sessions.archived, true)),
				not(eq(sessions.status, 'draft')),
			),
		)

	if (currentSessionId) {
		query = query.where(({ sessions }) => not(eq(sessions.id, currentSessionId)))
	}

	return query
		.orderBy(({ sessions }) => sessions.last_activity_at, 'desc')
		.limit(3)
		.select(({ sessions, tasks }) => ({
			id: sessions.id,
			title: sessions.title,
			summary: sessions.summary,
			status: sessions.status,
			taskName: tasks?.name,
		}))
}

// Searches session title/summary only; prompt text is intentionally excluded.
const sessionSearchQuery = (
	q: InitialQueryBuilder,
	sync: SyncContextValue,
	userId: string,
	debouncedSearch: string,
	searchIncludeShared: boolean,
) => {
	const pattern = `%${debouncedSearch}%`
	return q
		.from({ sessions: sync.sessionsCollection })
		.where(({ sessions }) => {
			const searchFilter = or(ilike(sessions.title, pattern), ilike(sessions.summary, pattern))
			return searchIncludeShared ? searchFilter : and(searchFilter, eq(sessions.resource_owner_user_id, userId))
		})
		.orderBy(({ sessions }) => sessions.last_activity_at, 'desc')
		.limit(5)
}

// Searches all synced tasks (including shared) unless `searchIncludeShared` is off.
const taskSearchQuery = (
	q: InitialQueryBuilder,
	sync: SyncContextValue,
	userId: string,
	debouncedSearch: string,
	searchIncludeShared: boolean,
) => {
	const pattern = `%${debouncedSearch}%`
	return q
		.from({ tasks: sync.tasksCollection })
		.where(({ tasks }) =>
			searchIncludeShared
				? ilike(tasks.name, pattern)
				: and(ilike(tasks.name, pattern), eq(tasks.resource_owner_user_id, userId)),
		)
		.orderBy(({ tasks }) => tasks.updated_at, 'desc')
		.limit(5)
}

type RecentSession = RowOf<ReturnType<typeof recentSessionsQuery>>
type SearchedSession = RowOf<ReturnType<typeof sessionSearchQuery>>
type TaskResult = RowOf<ReturnType<typeof taskSearchQuery>>

const MIN_SEARCH_LENGTH = 2
const SEARCH_DEBOUNCE = '150 millis'
const BUCKET_MS = 15_000

// Sort with 15-second bucketing to stabilize order; archived sessions are deprioritized below active ones.
const orderSessionResults = (searchResults: ReadonlyArray<SearchedSession>): ReadonlyArray<TableSession> =>
	[...searchResults]
		.sort((a, b) => {
			if (a.archived !== b.archived) {
				return a.archived ? 1 : -1
			}
			const bucketA = Math.floor(Number(a.last_activity_at) / BUCKET_MS)
			const bucketB = Math.floor(Number(b.last_activity_at) / BUCKET_MS)
			if (bucketB !== bucketA) {
				return bucketB - bucketA
			}
			return Number(b.created_at) - Number(a.created_at)
		})
		.map(toTableSession)

// Archived tasks are deprioritized below active ones (stable sort preserves updated_at order).
const orderTaskResults = (taskSearchResults: ReadonlyArray<TaskResult>): ReadonlyArray<TaskResult> =>
	[...taskSearchResults].sort((a, b) => {
		if (a.archived !== b.archived) {
			return a.archived ? 1 : -1
		}
		return 0
	})

type IconEntry = readonly [name: string, node: IconNode]

const APP_WINDOW_ICON: IconEntry = ['AppWindow', AppWindow]
const PLUS_ICON: IconEntry = ['Plus', Plus]
const BOT_ICON: IconEntry = ['Bot', Bot]
const REFRESH_ICON: IconEntry = ['RefreshCw', RefreshCw]
const LAYOUT_TEMPLATE_ICON: IconEntry = ['LayoutTemplate', LayoutTemplate]
const KEYBOARD_ICON: IconEntry = ['Keyboard', Keyboard]
// The icon of each `NAVIGATION_PAGE_METADATA` entry, as lucide data.
const TASKS_ICON: IconEntry = ['FolderKanban', FolderKanban]
const SESSIONS_ICON: IconEntry = ['List', List]
const DRAFTS_ICON: IconEntry = ['FileText', FileText]
const NEW_TASK_ICON: IconEntry = ['FolderPlus', FolderPlus]
const SETTINGS_ICON: IconEntry = ['Settings', Settings]
const ARCHIVED_TASKS_ICON: IconEntry = ['FolderArchive', FolderArchive]
const ARCHIVED_SESSIONS_ICON: IconEntry = ['Archive', Archive]

const StaticActionId = Schema.Literals([
	'newWindow',
	'createSession',
	'configureWorkspaces',
	'createTask',
	'settings',
	'checkForUpdates',
	'toggleMinimalist',
	'hotkeyHelp',
	'goToSessions',
	'goToTasks',
	'goToDrafts',
	'goToArchive',
	'goToArchivedTasks',
])
type StaticActionId = typeof StaticActionId.Type

interface StaticAction {
	readonly id: StaticActionId
	readonly label: string
	readonly icon: IconEntry
	readonly shortcut?: ShortcutDisplay | undefined
}

const { navigationAndCreation, global } = hotkeysCatalog

// In the order the palette draws them.
const STATIC_ACTIONS: ReadonlyArray<StaticAction> = [
	{ id: 'newWindow', label: 'New Window', icon: APP_WINDOW_ICON },
	{
		id: 'createSession',
		label: 'Create Session',
		icon: PLUS_ICON,
		shortcut: navigationAndCreation.shortcuts.createSession.display,
	},
	{ id: 'configureWorkspaces', label: 'Configure Workspaces', icon: BOT_ICON },
	{
		id: 'createTask',
		label: 'Create Task',
		icon: NEW_TASK_ICON,
		shortcut: navigationAndCreation.shortcuts.createTask.display,
	},
	{ id: 'settings', label: 'Settings', icon: SETTINGS_ICON, shortcut: global.shortcuts.settings.display },
	{ id: 'checkForUpdates', label: 'Check for updates', icon: REFRESH_ICON },
	{ id: 'toggleMinimalist', label: 'Toggle Minimalist UI', icon: LAYOUT_TEMPLATE_ICON },
	{ id: 'hotkeyHelp', label: 'Hotkeys Guide', icon: KEYBOARD_ICON, shortcut: global.shortcuts.hotkeyHelp.display },
	{ id: 'goToSessions', label: `Go to ${NAVIGATION_PAGE_METADATA.sessions.label}`, icon: SESSIONS_ICON },
	{ id: 'goToTasks', label: `Go to ${NAVIGATION_PAGE_METADATA.tasks.label}`, icon: TASKS_ICON },
	{ id: 'goToDrafts', label: `Go to ${NAVIGATION_PAGE_METADATA.drafts.label}`, icon: DRAFTS_ICON },
	{
		id: 'goToArchive',
		label: `Go to ${NAVIGATION_PAGE_METADATA.archivedSessions.label}`,
		icon: ARCHIVED_SESSIONS_ICON,
	},
	{
		id: 'goToArchivedTasks',
		label: `Go to ${NAVIGATION_PAGE_METADATA.archivedTasks.label}`,
		icon: ARCHIVED_TASKS_ICON,
	},
]

// The text of the keycaps `PaletteShortcut` draws, which cmdk added to the item's text.
const shortcutKeysText = (keys: ShortcutKeys): string => {
	if ('sequence' in keys) {
		return keys.sequence.join(',')
	}
	const combinations = 'combination' in keys ? [keys.combination] : keys.alternatives
	return combinations.map((combination, index) => `${index > 0 ? 'or' : ''}${combination.join('')}`).join('')
}

const shortcutText = (shortcut: string | ShortcutDisplay | undefined): string => {
	if (shortcut === undefined) {
		return ''
	}
	return typeof shortcut === 'string' ? shortcut : shortcutKeysText(shortcut[shortcutPlatform])
}

// An item with no `value` took its text as its value in cmdk: the label, then its keycaps.
const actionValue = (label: string, shortcut: string | ShortcutDisplay | undefined) =>
	`${label}${shortcutText(shortcut)}`

const visibleStaticActions = (): ReadonlyArray<StaticAction & { readonly value: string }> =>
	STATIC_ACTIONS.filter((action) => action.id !== 'newWindow' || isElectron()).map((action) => ({
		...action,
		value: actionValue(action.label, action.shortcut),
	}))

const RECENT_GROUP = 'Recent'
const ACTIONS_GROUP = 'Actions'
const TASKS_GROUP = 'Tasks'
const SESSIONS_GROUP = 'Sessions'

const PaletteMessage = UiSchema.TaggedEnum({
	ChangedIsOpen: { isOpen: Schema.Boolean },
	ChangedSearchValue: { searchValue: Schema.String },
	ChangedSearchIncludeShared: { searchIncludeShared: Schema.Boolean },
	ChangedRegisteredActions: { actions: opaque<ReadonlyMap<string, CommandPaletteAction>>() },
	ChangedUnreadSessionIds: { unreadSessionIds: opaque<ReadonlySet<string>>() },
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedCurrentSessionId: { currentSessionId: Schema.NullOr(Schema.String) },
	ChangedRecentSessions: { sessions: opaque<ReadonlyArray<RecentSession>>() },
	ChangedSessionSearchResults: { sessions: opaque<ReadonlyArray<TableSession>>() },
	ChangedTaskSearchResults: { tasks: opaque<ReadonlyArray<TaskResult>>() },
	WaitedSearchDebounce: { search: Schema.String },
	TypedPaletteSearch: { search: Schema.String },
	RequestedClosePalette: {},
	PressedTogglePaletteKey: {},
	PressedToggleIncludeSharedKey: {},
	ToggledIncludeShared: { checked: Schema.Boolean },
	PickedPaletteItem: { value: Schema.String },
})

const WriteSearchValue = Command.make(
	'app/command-palette/WriteSearchValue',
	{ args: { search: Schema.String } },
	({ search }) =>
		Effect.sync(() => useCommandPaletteStore.getState().setSearchValue(search)).pipe(Effect.as(Component.noop)),
)

const WriteSearchIncludeShared = Command.make(
	'app/command-palette/WriteSearchIncludeShared',
	{ args: { searchIncludeShared: Schema.Boolean } },
	({ searchIncludeShared }) =>
		Effect.sync(() => useCommandPaletteStore.getState().setSearchIncludeShared(searchIncludeShared)).pipe(
			Effect.as(Component.noop),
		),
)

// `close()` also resets the search text.
const ClosePalette = Command.make('app/command-palette/ClosePalette', { args: {} }, () =>
	Effect.sync(() => useCommandPaletteStore.getState().close()).pipe(Effect.as(Component.noop)),
)

const TogglePalette = Command.make('app/command-palette/TogglePalette', { args: {} }, () =>
	Effect.sync(() => useCommandPaletteStore.getState().toggle()).pipe(Effect.as(Component.noop)),
)

const runStaticAction = (id: StaticActionId): Effect.Effect<void> => {
	switch (id) {
		case 'newWindow':
			return Effect.tryPromise(() => openNewWindow()).pipe(Effect.ignore)
		case 'createSession':
			return navigate({ to: '/sessions/draft' })
		case 'configureWorkspaces':
			return navigate({ to: '/sessions/draft', search: { slashCommand: '/rpi:configure-workspaces' } })
		case 'createTask':
			return navigate({ to: '/tasks/new' })
		case 'settings':
			return navigate({ to: SETTINGS_SECTION_PATHS[DEFAULT_SETTINGS_SECTION] })
		case 'checkForUpdates':
			return navigate({ to: '/settings/updates', search: { updateCheck: true } })
		case 'toggleMinimalist':
			return toggleMinimalistLayout
		case 'hotkeyHelp':
			return Effect.sync(() => useHotkeyHelpStore.getState().open())
		case 'goToSessions':
			return navigate({ to: '/sessions', search: { tab: 'sessions' } })
		case 'goToTasks':
			return navigate({ to: '/sessions', search: { tab: 'tasks' } })
		case 'goToDrafts':
			return navigate({ to: '/sessions', search: { tab: 'drafts' } })
		case 'goToArchive':
			return navigate({ to: '/archive/sessions' })
		case 'goToArchivedTasks':
			return navigate({ to: '/archive/tasks' })
	}
}

const closePalette = Effect.sync(() => useCommandPaletteStore.getState().close())

const RunStaticAction = Command.make(
	'app/command-palette/RunStaticAction',
	{ args: { id: StaticActionId } },
	({ id }) => closePalette.pipe(Effect.andThen(runStaticAction(id)), Effect.as(Component.noop)),
)

const RunRegisteredAction = Command.make(
	'app/command-palette/RunRegisteredAction',
	{ args: { id: Schema.String } },
	({ id }) =>
		Effect.sync(() => {
			const action = useCommandPaletteStore.getState().actions.get(id)
			useCommandPaletteStore.getState().close()
			action?.onSelect()
		}).pipe(Effect.as(Component.noop)),
)

const OpenSession = Command.make(
	'app/command-palette/OpenSession',
	{ args: { sessionId: Schema.String } },
	({ sessionId }) =>
		closePalette.pipe(
			Effect.andThen(navigate({ to: '/sessions/$sessionId', params: { sessionId } })),
			Effect.as(Component.noop),
		),
)

const OpenTask = Command.make('app/command-palette/OpenTask', { args: { taskId: Schema.String } }, ({ taskId }) =>
	closePalette.pipe(
		Effect.andThen(navigate({ to: '/tasks/$taskId', params: { taskId } })),
		Effect.as(Component.noop),
	),
)

const paletteKeycap = <Msg>(h: Html.H<Msg>, key: string, id: string) =>
	KeyboardShortcut(h, { size: 'xs', class: 'h-5 min-w-5 justify-center px-1.5 text-[10px]!' }).key(id).children(key)

const paletteShortcutKeys = <Msg>(h: Html.H<Msg>, keys: ShortcutKeys) => {
	if ('sequence' in keys) {
		return [paletteKeycap(h, keys.sequence.join(','), 'sequence')]
	}

	const combinations = 'combination' in keys ? [keys.combination] : keys.alternatives
	return combinations.flatMap((combination, index) => [
		index > 0
			? h.span.class('px-0.5 text-[9px] text-muted-foreground').key(`or-${index}`).children('or')
			: undefined,
		...combination.map((key, keyIndex) => paletteKeycap(h, key, `${index}-${keyIndex}`)),
	])
}

const paletteShortcut = <Msg>(h: Html.H<Msg>, shortcut: string | ShortcutDisplay) =>
	CommandShortcut(h, { class: 'flex items-center gap-1 tracking-normal' }).children(
		typeof shortcut === 'string'
			? [paletteKeycap(h, shortcut, 'keycap')]
			: paletteShortcutKeys(h, shortcut[shortcutPlatform]),
	)

const recentSessionStatusIcon = <Msg>(h: Html.H<Msg>, status: string | null | undefined, isUnread: boolean) =>
	h.span
		.class('flex size-4 shrink-0 items-center justify-center overflow-hidden')
		.children(renderSessionStatusIndicator(h, status) ?? (isUnread ? UnreadBullet(h) : null))

const sharedBadge = <Msg>(h: Html.H<Msg>) =>
	h.span.class('text-xs rounded-md px-1.5 py-0.5 bg-muted text-muted-foreground').key('shared').children('shared')

const archivedBadge = <Msg>(h: Html.H<Msg>) =>
	h.span.class('text-xs text-muted-foreground/70').key('archived').children('Archived')

const itemIcon = <Msg>(h: Html.H<Msg>, [name, node]: IconEntry, className: string) =>
	Icon(h, name, node, { class: className })

// The action's `icon` is a React component the registry's callers pass in, so React draws it.
const registeredActionIcon = <Msg>(h: Html.H<Msg>, icon: NonNullable<CommandPaletteAction['icon']>) =>
	h.span
		.style({ display: 'contents' })
		.key('icon')
		.onMount(MountReact({ render: () => createElement(icon, { className: 'mr-2 h-4 w-4' }) }))

type PaletteTarget =
	| { readonly kind: 'static'; readonly id: StaticActionId }
	| { readonly kind: 'registered'; readonly id: string }
	| { readonly kind: 'task'; readonly id: string }
	| { readonly kind: 'session'; readonly id: string }

interface PaletteModel {
	readonly registeredActions: ReadonlyMap<string, CommandPaletteAction>
	readonly recentSessions: ReadonlyArray<RecentSession>
	readonly taskResults: ReadonlyArray<TaskResult>
	readonly sessionResults: ReadonlyArray<TableSession>
	readonly searchValue: string
}

// The sessions the "Sessions" group draws: one that "Recent" already shows (while the debounce still lags a cleared
// search) is left out, because an item's value is its identity.
const searchedSessions = (model: PaletteModel): ReadonlyArray<TableSession> => {
	if (model.searchValue.length !== 0) {
		return model.sessionResults
	}
	const recentIds = new Set(model.recentSessions.map((session) => session.id))
	return model.sessionResults.filter((session) => !recentIds.has(session.id))
}

const showsRecent = (model: PaletteModel) => model.searchValue.length === 0 && model.recentSessions.length > 0

const targetOf = (value: string, model: PaletteModel): PaletteTarget | undefined => {
	const staticAction = visibleStaticActions().find((action) => action.value === value)
	if (staticAction !== undefined) {
		return { kind: 'static', id: staticAction.id }
	}
	const registered = [...model.registeredActions.values()].find(
		(action) => actionValue(action.label, action.shortcut) === value,
	)
	if (registered !== undefined) {
		return { kind: 'registered', id: registered.id }
	}
	if (model.taskResults.some((task) => buildTaskCommandValue(task) === value)) {
		return { kind: 'task', id: value }
	}
	if (
		(showsRecent(model) && model.recentSessions.some((session) => buildSessionCommandValue(session) === value)) ||
		searchedSessions(model).some((session) => buildSessionCommandValue(session) === value)
	) {
		return { kind: 'session', id: value }
	}
	return undefined
}

// The command palette (Cmd+K): quick actions, recent sessions, and a debounced search of tasks and sessions. It is
// opened and closed through `useCommandPaletteStore`, which other code registers actions in.
// Draw it as `CommandPalette(h, { props: {} })`.
export const CommandPalette = Html.component({
	name: 'CommandPalette',
	props: Schema.Struct({}),
	model: Schema.Struct({
		isOpen: Schema.Boolean,
		searchValue: Schema.String,
		debouncedSearch: Schema.String,
		searchIncludeShared: Schema.Boolean,
		userId: Schema.NullOr(Schema.String),
		currentSessionId: Schema.NullOr(Schema.String),
		registeredActions: opaque<ReadonlyMap<string, CommandPaletteAction>>(),
		unreadSessionIds: opaque<ReadonlySet<string>>(),
		recentSessions: opaque<ReadonlyArray<RecentSession>>(),
		sessionResults: opaque<ReadonlyArray<TableSession>>(),
		taskResults: opaque<ReadonlyArray<TaskResult>>(),
	}),
	message: PaletteMessage,
}).make({
	init: () => {
		const palette = useCommandPaletteStore.getState()
		return {
			isOpen: palette.isOpen,
			searchValue: palette.searchValue,
			debouncedSearch: palette.searchValue,
			searchIncludeShared: palette.searchIncludeShared,
			userId: null,
			currentSessionId: null,
			registeredActions: palette.actions,
			unreadSessionIds: useUnreadStore.getState().unreadSessionIds,
			recentSessions: [],
			sessionResults: [],
			taskResults: [],
		}
	},
	update: {
		ChangedIsOpen: ($, { isOpen }) => $.evolve({ isOpen }),
		ChangedSearchValue: ($, { searchValue }) => $.evolve({ searchValue }),
		ChangedSearchIncludeShared: ($, { searchIncludeShared }) => $.evolve({ searchIncludeShared }),
		ChangedRegisteredActions: ($, { actions }) => $.evolve({ registeredActions: actions }),
		ChangedUnreadSessionIds: ($, { unreadSessionIds }) => $.evolve({ unreadSessionIds }),
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedCurrentSessionId: ($, { currentSessionId }) => $.evolve({ currentSessionId }),
		ChangedRecentSessions: ($, { sessions }) => $.evolve({ recentSessions: sessions }),
		ChangedSessionSearchResults: ($, { sessions }) => $.evolve({ sessionResults: sessions }),
		ChangedTaskSearchResults: ($, { tasks }) => $.evolve({ taskResults: tasks }),
		WaitedSearchDebounce: ($, { search }) => $.evolve({ debouncedSearch: search }),
		TypedPaletteSearch: ($, { search }) => $.evolve({ searchValue: search }).run(WriteSearchValue.make({ search })),
		RequestedClosePalette: ($) => $.evolve({ isOpen: false, searchValue: '' }).run(ClosePalette.make({})),
		PressedTogglePaletteKey: ($) =>
			$.evolve($.model.isOpen ? { isOpen: false, searchValue: '' } : { isOpen: true }).run(
				TogglePalette.make({}),
			),
		PressedToggleIncludeSharedKey: ($) =>
			$.evolve({ searchIncludeShared: !$.model.searchIncludeShared }).run(
				WriteSearchIncludeShared.make({ searchIncludeShared: !$.model.searchIncludeShared }),
			),
		ToggledIncludeShared: ($, { checked }) =>
			$.evolve({ searchIncludeShared: checked }).run(
				WriteSearchIncludeShared.make({ searchIncludeShared: checked }),
			),
		PickedPaletteItem: ($, { value }) => {
			const target = targetOf(value, $.model)
			if (target === undefined) {
				return $.model
			}
			const closed = $.evolve({ isOpen: false, searchValue: '' })
			switch (target.kind) {
				case 'static':
					return closed.run(RunStaticAction.make({ id: target.id }))
				case 'registered':
					return closed.run(RunRegisteredAction.make({ id: target.id }))
				case 'task':
					return closed.run(OpenTask.make({ taskId: target.id }))
				case 'session':
					return closed.run(OpenSession.make({ sessionId: target.id }))
			}
		},
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'palette-open',
			zustandStream(useCommandPaletteStore, (state) => state.isOpen).pipe(
				Stream.map((isOpen) => PaletteMessage.ChangedIsOpen({ isOpen })),
			),
		),
		Subscription.make(
			'palette-search',
			zustandStream(useCommandPaletteStore, (state) => state.searchValue).pipe(
				Stream.map((searchValue) => PaletteMessage.ChangedSearchValue({ searchValue })),
			),
		),
		Subscription.make(
			'palette-include-shared',
			zustandStream(useCommandPaletteStore, (state) => state.searchIncludeShared).pipe(
				Stream.map((searchIncludeShared) => PaletteMessage.ChangedSearchIncludeShared({ searchIncludeShared })),
			),
		),
		Subscription.make(
			'palette-actions',
			zustandStream(useCommandPaletteStore, (state) => state.actions).pipe(
				Stream.map((actions) => PaletteMessage.ChangedRegisteredActions({ actions })),
			),
		),
		Subscription.make(
			'unread-sessions',
			zustandStream(useUnreadStore, (state) => state.unreadSessionIds).pipe(
				Stream.map((unreadSessionIds) => PaletteMessage.ChangedUnreadSessionIds({ unreadSessionIds })),
			),
		),
		Subscription.make(
			'user-id',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ user }) => user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => PaletteMessage.ChangedUserId({ userId })),
			),
		),
		Subscription.make(
			'current-session-id',
			pathParamStream('sessionId').pipe(
				Stream.map((sessionId) =>
					PaletteMessage.ChangedCurrentSessionId({ currentSessionId: sessionId ?? null }),
				),
			),
		),
		// `useDebounce(searchValue, 150)`: the search once it has held still.
		Subscription.make('search-debounce', [model.searchValue], ([search]) =>
			Stream.fromEffect(
				Effect.sleep(SEARCH_DEBOUNCE).pipe(Effect.as(PaletteMessage.WaitedSearchDebounce({ search }))),
			),
		),
		Subscription.make('recent-sessions', [model.userId, model.currentSessionId], ([userId, currentSessionId]) =>
			syncLiveQueryStream((q, sync) =>
				userId === null ? undefined : recentSessionsQuery(q, sync, userId, currentSessionId),
			).pipe(Stream.map((read) => PaletteMessage.ChangedRecentSessions({ sessions: read.data ?? [] }))),
		),
		Subscription.make(
			'session-search',
			[model.userId, model.debouncedSearch, model.searchIncludeShared],
			([userId, debouncedSearch, searchIncludeShared]) =>
				syncLiveQueryStream((q, sync) =>
					userId === null || debouncedSearch.length < MIN_SEARCH_LENGTH
						? undefined
						: sessionSearchQuery(q, sync, userId, debouncedSearch, searchIncludeShared),
				).pipe(
					Stream.map((read) =>
						PaletteMessage.ChangedSessionSearchResults({ sessions: orderSessionResults(read.data ?? []) }),
					),
				),
		),
		Subscription.make(
			'task-search',
			[model.userId, model.debouncedSearch, model.searchIncludeShared],
			([userId, debouncedSearch, searchIncludeShared]) =>
				syncLiveQueryStream((q, sync) =>
					userId === null || debouncedSearch.length < MIN_SEARCH_LENGTH
						? undefined
						: taskSearchQuery(q, sync, userId, debouncedSearch, searchIncludeShared),
				).pipe(
					Stream.map((read) =>
						PaletteMessage.ChangedTaskSearchResults({ tasks: orderTaskResults(read.data ?? []) }),
					),
				),
		),
		// Option+S toggles "include shared" while the palette is open.
		Subscription.make(
			'hotkey-include-shared',
			hotkeyStream('alt+s', {
				scopes: [HOTKEY_SCOPES.COMMAND_PALETTE],
				enableOnFormTags: true,
				enableOnContentEditable: true,
				preventDefault: true,
			}).pipe(Stream.map(() => PaletteMessage.PressedToggleIncludeSharedKey())),
		),
		// Cmd+K toggles the palette.
		Subscription.make(
			'hotkey-toggle-palette',
			hotkeyStream(hotkeysCatalog.global.shortcuts.commandPalette.reactHotkeys, {
				scopes: [
					HOTKEY_SCOPES.ROOT,
					HOTKEY_SCOPES.SESSIONS_LIST,
					HOTKEY_SCOPES.SESSION_DETAIL,
					HOTKEY_SCOPES.DRAFT_LAUNCHER,
					HOTKEY_SCOPES.TASK_NEW,
				],
				enableOnFormTags: true,
				enableOnContentEditable: true,
				preventDefault: true,
			}).pipe(Stream.map(() => PaletteMessage.PressedTogglePaletteKey())),
		),
		model.isOpen &&
			Subscription.make(
				'palette-scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.COMMAND_PALETTE,
					rootScopeDisabled: true,
					componentName: 'CommandPalette',
				}),
			),
	],
	view: (h, model) => {
		const staticActions = visibleStaticActions()
		const registeredActions = [...model.registeredActions.values()]
		const sessions = searchedSessions(model)
		const recentVisible = showsRecent(model)

		const staticById = new Map(staticActions.map((action) => [action.value, action]))
		const registeredByValue = new Map(
			registeredActions.map((action) => [actionValue(action.label, action.shortcut), action]),
		)
		const recentById = new Map(model.recentSessions.map((session) => [session.id, session]))
		const tasksById = new Map(model.taskResults.map((task) => [task.id, task]))
		const sessionsById = new Map(sessions.map((session) => [session.id, session]))

		const recentItems = recentVisible
			? model.recentSessions.map((session) => ({
					value: buildSessionCommandValue(session),
					keywords: buildSessionCommandKeywords({
						title: session.title ?? undefined,
						summary: session.summary ?? undefined,
						taskName: session.taskName ?? undefined,
					}),
					group: RECENT_GROUP,
				}))
			: []

		const items = [
			...recentItems,
			...staticActions.map((action) => ({ value: action.value, group: ACTIONS_GROUP })),
			...registeredActions.map((action) => ({
				value: actionValue(action.label, action.shortcut),
				group: ACTIONS_GROUP,
			})),
			...model.taskResults.map((task) => ({
				value: buildTaskCommandValue(task),
				keywords: buildTaskCommandKeywords(task),
				group: TASKS_GROUP,
			})),
			...sessions.map((session) => ({
				value: buildSessionCommandValue(session),
				keywords: buildSessionCommandKeywords(session),
				group: SESSIONS_GROUP,
			})),
		]

		return CommandDialog(h, {
			props: {
				open: model.isOpen,
				finalFocus: false,
				showCloseButton: false,
				class: `sm:max-w-xl top-[15%] translate-y-0 border-0 [&_[data-slot=command-input-wrapper]]:border-0 [&_[data-slot=command-input-wrapper]]:bg-accent/5 ${PALETTE_ITEM_STYLES}`,
				items,
				search: model.searchValue,
			},
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => PaletteMessage.RequestedClosePalette(),
				Typed: ({ search }) => PaletteMessage.TypedPaletteSearch({ search }),
				Picked: ({ value }) => PaletteMessage.PickedPaletteItem({ value }),
				Highlighted: () => undefined,
			},
			view: (command) => {
				const itemNode = (item: { readonly value: string; readonly group?: string | undefined }) => {
					if (item.group === RECENT_GROUP) {
						const session = recentById.get(item.value)
						if (session === undefined) {
							return undefined
						}
						return CommandItem(h, command, {
							value: item.value,
							class: 'flex items-center gap-3 px-5 py-3',
							children: [
								itemIcon(h, SESSIONS_ICON, 'w-4 h-4 text-muted-foreground shrink-0').key('icon'),
								recentSessionStatusIcon(h, session.status, model.unreadSessionIds.has(session.id)).key(
									'status',
								),
								session.taskName
									? h.span
											.class('flex items-center gap-1.5 min-w-0 flex-1')
											.key('title')
											.children(
												h.span
													.class('shrink-0 max-w-[20ch] truncate')
													.children(session.taskName),
												h.span
													.class('recent-session-caret shrink-0 text-primary font-semibold')
													.children('›'),
												h.span
													.class('truncate min-w-0')
													.children(session.title || session.summary || 'Untitled Session'),
											)
									: h.span
											.class('truncate flex-1')
											.key('title')
											.children(session.title || session.summary || 'Untitled Session'),
							],
						}).key(`${RECENT_GROUP}:${item.value}`)
					}
					if (item.group === ACTIONS_GROUP) {
						const action = staticById.get(item.value)
						if (action !== undefined) {
							return CommandItem(h, command, {
								value: item.value,
								children: [
									itemIcon(h, action.icon, 'mr-2 h-4 w-4').key('icon'),
									h.span.key('label').children(action.label),
									action.shortcut === undefined
										? undefined
										: paletteShortcut(h, action.shortcut).key('shortcut'),
								],
							}).key(`${ACTIONS_GROUP}:${item.value}`)
						}
						const registered = registeredByValue.get(item.value)
						if (registered === undefined) {
							return undefined
						}
						return CommandItem(h, command, {
							value: item.value,
							children: [
								registered.icon === undefined ? undefined : registeredActionIcon(h, registered.icon),
								h.span.key('label').children(registered.label),
								registered.shortcut
									? paletteShortcut(h, registered.shortcut).key('shortcut')
									: undefined,
							],
						}).key(`${ACTIONS_GROUP}:${item.value}`)
					}
					if (item.group === TASKS_GROUP) {
						const task = tasksById.get(item.value)
						if (task === undefined) {
							return undefined
						}
						return CommandItem(h, command, {
							value: item.value,
							children: [
								itemIcon(h, TASKS_ICON, 'mr-2 h-4 w-4 shrink-0').key('icon'),
								h.span.class('truncate').key('name').children(task.name),
								h.span
									.class('ml-auto flex shrink-0 items-center gap-2')
									.key('badges')
									.children(
										task.resource_owner_user_id !== model.userId ? sharedBadge(h) : undefined,
										task.archived ? archivedBadge(h) : undefined,
									),
							],
						}).key(`${TASKS_GROUP}:${item.value}`)
					}
					const session = sessionsById.get(item.value)
					if (session === undefined) {
						return undefined
					}
					return CommandItem(h, command, {
						value: item.value,
						children: [
							itemIcon(h, SESSIONS_ICON, 'mr-2 h-4 w-4 shrink-0').key('icon'),
							h.span
								.class('truncate')
								.key('title')
								.children(session.title || session.summary || session.query || 'Untitled Session'),
							h.span
								.class('ml-auto flex shrink-0 items-center gap-2')
								.key('badges')
								.children(
									session.resourceOwnerUserId !== model.userId ? sharedBadge(h) : undefined,
									session.archived ? archivedBadge(h) : undefined,
								),
						],
					}).key(`${SESSIONS_GROUP}:${item.value}`)
				}

				return [
					CommandInput(h, command, { placeholder: 'Search commands, tasks, and sessions...' }),
					CommandList(h, command, {
						children: [
							CommandEmpty(h, command, {
								children: [
									model.debouncedSearch.length >= MIN_SEARCH_LENGTH
										? 'No results found.'
										: 'Type to search tasks and sessions...',
								],
							}),
							...command.layout.map((segment) =>
								CommandGroup(h, {
									group: segment.group ?? ACTIONS_GROUP,
									heading: segment.group ?? undefined,
									children: segment.items.map(itemNode),
								}).key(segment.group ?? ACTIONS_GROUP),
							),
						],
					}),
					// Footer with hints and filter
					h.div
						.class('bg-accent/5 px-3 py-2 text-xs text-muted-foreground flex justify-between items-center')
						.children(
							h.div
								.class('flex gap-3')
								.children(h.span.children('↑↓ Navigate'), h.span.children('↵ Select')),
							h.div.class('flex items-center gap-2').children(
								Label(h, {
									class: 'text-xs text-muted-foreground cursor-pointer flex items-center gap-1',
								})
									.attr('for', 'search-include-shared')
									.children(
										'Include shared',
										h.kbd
											.class(
												'px-1 py-0.5 text-[10px] font-medium bg-background/50 rounded border border-border',
											)
											.children('⌥+s'),
									),
								Switch(h, {
									checked: model.searchIncludeShared,
									class: 'scale-75',
									onCheckedChange: (checked) => PaletteMessage.ToggledIncludeShared({ checked }),
								}).attr('id', 'search-include-shared'),
							),
						),
				]
			},
		})
	},
})
