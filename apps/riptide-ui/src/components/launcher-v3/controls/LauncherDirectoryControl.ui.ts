import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	CommandDialog,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	type CommandItemData,
} from '@humanlayer/ui/components/command.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { fuzzySearch } from '@humanlayer/ui/lib/fuzzy-search'
import { Data, Effect, Schema, Stream } from 'effect'
import { ChevronDown, Clock, Folder, FolderGit2, FolderOpen, Plus } from 'lucide'

import {
	applyBrowseExpansion,
	applyDirectoryRead,
	expandBrowsePath,
	readBrowseDirectories,
	startFilesystemBrowse,
} from '@/integrations/desktop/filesystem.ui'
import {
	type BrowseExpansion,
	type DirectoryRead,
	filesystemBrowserFields,
	initialFilesystemBrowser,
} from '@/integrations/tauri/filesystem.ui'

export interface LauncherDirectoryProjectOption {
	id: string
	name: string
	repositoryCount: number
}

export type LauncherDirectoryControlState =
	| { status: 'host-required' }
	| {
			status: 'ready'
			useFilesystem: boolean
			recentDirectories: readonly string[]
			projects: readonly LauncherDirectoryProjectOption[]
	  }

export function splitDirectoryDisplay(path: string): { prefix: string; basename: string } {
	const trimmed = path.trim().replace(/[\\/]+$/, '')
	if (!trimmed) return { prefix: '', basename: '' }
	const separator = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
	if (separator < 0) return { prefix: '', basename: trimmed }
	return { prefix: trimmed.slice(0, separator + 1), basename: trimmed.slice(separator + 1) }
}

export const PALETTE_ITEM_STYLES = [
	'[&_[data-slot=command-item]]:rounded-none',
	'[&_[data-slot=command-item]]:border-l-2',
	'[&_[data-slot=command-item]]:border-l-transparent',
	'[&_[data-slot=command-item][data-selected=true]]:border-l-[var(--terminal-accent)]',
	'[&_[data-slot=command-item][data-selected=true]]:bg-accent/10',
	'[&_[data-slot=command-item][data-selected=true]]:text-foreground',
	"[&_[data-slot=command-item][data-selected=true]_svg:not([class*='text-'])]:text-muted-foreground",
].join(' ')

export interface FilesystemPreviewItem {
	name: string
	path: string
}

export function filterProjects(
	projects: readonly LauncherDirectoryProjectOption[],
	searchValue: string,
): readonly LauncherDirectoryProjectOption[] {
	if (projects.length === 0) return projects
	if (!searchValue.trim()) return projects
	if (searchValue.startsWith('/') || searchValue.startsWith('~') || searchValue.startsWith('.')) return projects
	const results = fuzzySearch(
		projects.map((p) => ({ ...p })),
		searchValue,
		{ keys: ['name'], threshold: 0.3 },
	)
	return results.map((r) => r.item)
}

export function filterRecents(recentDirectories: readonly string[], searchValue: string): readonly string[] {
	if (recentDirectories.length === 0) return recentDirectories
	if (!searchValue.trim()) return recentDirectories
	const results = fuzzySearch(
		recentDirectories.map((path) => ({ path })),
		searchValue,
		{ keys: ['path'], threshold: 0.3 },
	)
	return results.map((r) => r.item.path)
}

export function previewFilesystemDirectories(
	enabled: boolean,
	directories: readonly { name: string; path: string }[],
	searchValue: string,
): readonly FilesystemPreviewItem[] {
	if (!enabled || !searchValue || directories.length === 0) return []

	const lastSlashIdx = searchValue.lastIndexOf('/')
	const searchTerm = lastSlashIdx === -1 ? searchValue : searchValue.substring(lastSlashIdx + 1)

	if (searchTerm) {
		const results = fuzzySearch(
			directories.map((d) => ({ name: d.name, path: d.path })),
			searchTerm,
			{ keys: ['name'], threshold: 0.01, minMatchCharLength: 1 },
		)
		return results.slice(0, 10).map((r) => ({ name: r.item.name, path: r.item.path }))
	}

	return directories.slice(0, 10).map((d) => ({ name: d.name, path: d.path }))
}

export const LauncherDirectoryControlProps = Schema.Struct({
	state: opaque<LauncherDirectoryControlState>(),
	value: Schema.String,
	searchValue: Schema.String,
	selectedProject: Schema.NullOr(opaque<LauncherDirectoryProjectOption>()),
	open: Schema.Boolean,
	disabled: Schema.optional(Schema.Boolean),
	// The React `onCreateProject` being given.
	createProjectEnabled: Schema.optional(Schema.Boolean),
})

export const LauncherDirectoryControlModel = Schema.Struct({
	...filesystemBrowserFields,
	// The last base path the typed search asked to browse: a new search under the same directory reads nothing.
	lastBrowsed: Schema.String,
})

export const LauncherDirectoryControlMessage = UiSchema.TaggedEnum({
	ClickedOpenButton: {},
	RequestedCloseDialog: {},
	UpdatedSearchInput: { value: Schema.String },
	PressedSearchTab: {},
	PickedCommandItem: { value: Schema.String },
	ChangedSearch: { search: Schema.String },
	CompletedExpandBrowsePath: { expansion: opaque<BrowseExpansion>() },
	CompletedReadBrowseDirectories: { read: opaque<DirectoryRead>() },
})

export const LauncherDirectoryControlEvents = UiSchema.TaggedEnum({
	RequestedOpen: {},
	RequestedClose: {},
	UpdatedSearch: { value: Schema.String },
	Confirmed: { value: Schema.String },
	Blurred: {},
	RequestedPickDirectory: {},
	PickedRecent: { value: Schema.String },
	PickedProject: { projectId: Schema.String },
	RequestedCreateProject: {},
})

const ExpandDirectoryBrowse = Command.make(
	'app/launcherV3/ExpandDirectoryBrowse',
	{ args: { searchPath: Schema.String } },
	({ searchPath }) =>
		expandBrowsePath(searchPath).pipe(
			Effect.map((expansion) => LauncherDirectoryControlMessage.CompletedExpandBrowsePath({ expansion })),
		),
)

const ReadDirectoryBrowse = Command.make(
	'app/launcherV3/ReadDirectoryBrowse',
	{ args: { basePath: Schema.String } },
	({ basePath }) =>
		readBrowseDirectories(basePath).pipe(
			Effect.map((read) => LauncherDirectoryControlMessage.CompletedReadBrowseDirectories({ read })),
		),
)

// What each row of the palette is: its value is what cmdk took from the row's text (or its `value`), and it ties the pick to what the row does.
type DirectoryRow = Data.TaggedEnum<{
	TypedDirectory: { readonly value: string; readonly directory: string }
	Project: { readonly value: string; readonly project: LauncherDirectoryProjectOption }
	CreateProject: { readonly value: string }
	PickDirectory: { readonly value: string }
	Path: { readonly value: string; readonly item: FilesystemPreviewItem }
	Recent: { readonly value: string; readonly directory: string }
}>
const DirectoryRow = Data.taggedEnum<DirectoryRow>()

interface DirectoryGroup {
	readonly id: string
	readonly heading?: string | undefined
	readonly rows: ReadonlyArray<DirectoryRow>
}

const directoryGroupsOf = (
	props: typeof LauncherDirectoryControlProps.Type,
	directories: FilesystemPreviewItem[],
): ReadonlyArray<DirectoryGroup> => {
	const { state, searchValue } = props
	if (state.status !== 'ready') {
		return []
	}
	const useFilesystem = state.useFilesystem
	const canCreateProject = useFilesystem && props.createProjectEnabled === true
	const projects = filterProjects(state.projects, searchValue)
	const recents = filterRecents(state.recentDirectories, searchValue)
	const preview = previewFilesystemDirectories(useFilesystem, directories, searchValue)
	const groups: DirectoryGroup[] = [
		{
			id: 'typed',
			rows:
				!useFilesystem && searchValue.trim()
					? [DirectoryRow.TypedDirectory({ value: 'use-typed-directory', directory: searchValue.trim() })]
					: [],
		},
		{
			id: 'projects',
			heading: 'Projects',
			rows: projects.map((project) =>
				DirectoryRow.Project({
					value: `${project.name}${project.repositoryCount} ${project.repositoryCount === 1 ? 'repo' : 'repos'}`,
					project,
				}),
			),
		},
		{ id: 'create', rows: canCreateProject ? [DirectoryRow.CreateProject({ value: 'create-new-project' })] : [] },
		{ id: 'picker', rows: useFilesystem ? [DirectoryRow.PickDirectory({ value: 'Open directory picker' })] : [] },
		{
			id: 'paths',
			heading: 'Paths',
			rows: preview.map((item) => DirectoryRow.Path({ value: item.name, item })),
		},
		{
			id: 'recent',
			heading: 'Recent',
			rows: recents.map((directory) => DirectoryRow.Recent({ value: directory, directory })),
		},
	]
	return groups.filter((group) => group.rows.length > 0)
}

const firstPathOf = (props: typeof LauncherDirectoryControlProps.Type, directories: FilesystemPreviewItem[]) =>
	props.state.status === 'ready'
		? (previewFilesystemDirectories(props.state.useFilesystem, directories, props.searchValue)[0]?.path ?? null)
		: null

const baseDirectoryOf = (search: string) => search.substring(0, search.lastIndexOf('/') + 1)

const RowIcon = <Msg>(h: Html.H<Msg>, row: DirectoryRow) =>
	DirectoryRow.$match(row, {
		TypedDirectory: () => Icon(h, 'Folder', Folder, { class: 'size-4 shrink-0' }),
		Path: () => Icon(h, 'Folder', Folder, { class: 'size-4 shrink-0' }),
		Project: () => Icon(h, 'FolderGit2', FolderGit2, { class: 'size-4 shrink-0 text-[var(--terminal-accent)]' }),
		CreateProject: () => Icon(h, 'Plus', Plus, { class: 'size-4 shrink-0 text-[var(--terminal-accent)]' }),
		PickDirectory: () =>
			Icon(h, 'FolderOpen', FolderOpen, { class: 'size-4 shrink-0 text-[var(--terminal-accent)]' }),
		Recent: () => Icon(h, 'Clock', Clock, { class: 'size-3.5 shrink-0 text-muted-foreground' }),
	})

const rowLabel = <Msg>(h: Html.H<Msg>, row: DirectoryRow) =>
	DirectoryRow.$match(row, {
		TypedDirectory: ({ directory }) => [h.span.class('truncate').children(`Use directory ${directory}`)],
		Project: ({ project }) => [
			h.span.class('truncate').children(project.name),
			h.span
				.class('ml-auto shrink-0 text-xs text-muted-foreground')
				.children(`${project.repositoryCount} ${project.repositoryCount === 1 ? 'repo' : 'repos'}`),
		],
		CreateProject: () => [h.span.children('Create new project')],
		PickDirectory: () => [h.span.children('Open directory picker')],
		Path: ({ item }) => [h.span.class('truncate font-mono text-xs').children(item.name)],
		Recent: ({ directory }) => [h.span.class('truncate font-mono text-xs').children(directory)],
	})

// The working-directory button and its command palette, as one control. The palette is drawn before the button, inside the kit's one wrapper.
// `LauncherDirectoryControl(h, { props: { state, value, searchValue, selectedProject, open, disabled?, createProjectEnabled? }, onEmit: { RequestedOpen, RequestedClose, UpdatedSearch: ({ value }) => msg, Confirmed: ({ value }) => msg, Blurred, RequestedPickDirectory, PickedRecent: ({ value }) => msg, PickedProject: ({ projectId }) => msg, RequestedCreateProject } })`.
export const LauncherDirectoryControl = Html.component({
	name: 'LauncherDirectoryControl',
	props: LauncherDirectoryControlProps,
	model: LauncherDirectoryControlModel,
	message: LauncherDirectoryControlMessage,
	events: LauncherDirectoryControlEvents,
}).make({
	init: () => ({ ...initialFilesystemBrowser(), lastBrowsed: '' }),
	update: {
		ClickedOpenButton: ($) => $.emit(LauncherDirectoryControlEvents.RequestedOpen()),
		// `handleOpenChange(false)`: the open change, then the blur.
		RequestedCloseDialog: ($) =>
			$.emit(LauncherDirectoryControlEvents.RequestedClose(), LauncherDirectoryControlEvents.Blurred()),
		UpdatedSearchInput: ($, { value }) => $.emit(LauncherDirectoryControlEvents.UpdatedSearch({ value })),
		PressedSearchTab: ($) => {
			const firstPath = firstPathOf($.props, [...$.model.directories])
			return firstPath === null
				? $.model
				: $.emit(LauncherDirectoryControlEvents.UpdatedSearch({ value: firstPath }))
		},
		PickedCommandItem: ($, { value }) => {
			if ($.props.disabled === true) {
				return $.model
			}
			const row = directoryGroupsOf($.props, [...$.model.directories])
				.flatMap((group) => group.rows)
				.find((candidate) => candidate.value === value)
			if (row === undefined) {
				return $.model
			}
			return DirectoryRow.$match(row, {
				TypedDirectory: ({ directory }) =>
					$.emit(LauncherDirectoryControlEvents.Confirmed({ value: directory })),
				Project: ({ project }) =>
					$.emit(LauncherDirectoryControlEvents.PickedProject({ projectId: project.id })),
				CreateProject: () => $.emit(LauncherDirectoryControlEvents.RequestedCreateProject()),
				PickDirectory: () => $.emit(LauncherDirectoryControlEvents.RequestedPickDirectory()),
				Path: ({ item }) => $.emit(LauncherDirectoryControlEvents.Confirmed({ value: item.path })),
				Recent: ({ directory }) => $.emit(LauncherDirectoryControlEvents.PickedRecent({ value: directory })),
			})
		},
		// The hook's effect: browse a base path once, however the text under it changes.
		ChangedSearch: ($, { search }) => {
			const basePath = baseDirectoryOf(search)
			if (basePath === '' || basePath === $.model.lastBrowsed) {
				return $.model
			}
			const started = startFilesystemBrowse($.model)
			const next = { ...$.model, ...started.model, lastBrowsed: basePath }
			return started.expand ? $.set(next).run(ExpandDirectoryBrowse.make({ searchPath: search })) : $.set(next)
		},
		CompletedExpandBrowsePath: ($, { expansion }) => {
			const applied = applyBrowseExpansion($.model, expansion)
			const next = { ...$.model, ...applied.model }
			return applied.read === null
				? $.set(next)
				: $.set(next).run(ReadDirectoryBrowse.make({ basePath: applied.read }))
		},
		CompletedReadBrowseDirectories: ($, { read }) => $.set({ ...$.model, ...applyDirectoryRead($.model, read) }),
	},
	subscriptions: ({ props }) => [
		props.state.status === 'ready' &&
			props.state.useFilesystem &&
			props.searchValue !== '' &&
			Subscription.make('browse-search', props.searchValue, (search) =>
				Stream.make(LauncherDirectoryControlMessage.ChangedSearch({ search })),
			),
	],
	view: (h, model) => {
		const { state, value, searchValue, selectedProject, open } = h.props
		const disabled = h.props.disabled ?? false
		const display = splitDirectoryDisplay(value)
		const projects = state.status === 'ready' ? state.projects : []
		const useFilesystem = state.status === 'ready' && state.useFilesystem
		const groups = directoryGroupsOf(h.props, [...model.directories])
		const items = groups.flatMap((group) =>
			group.rows.map((row): CommandItemData => ({ value: row.value, disabled, group: group.id })),
		)
		const firstPath = firstPathOf(h.props, [...model.directories])

		return h.div.class('contents').children(
			CommandDialog(h, {
				props: {
					open,
					title: 'Choose project or directory',
					description: 'Search projects or type a directory path',
					showCloseButton: false,
					shouldFilter: false,
					class: `sm:max-w-xl top-[15%] translate-y-0 border-0 [&_[cmdk-item]]:py-1.5 [&_[data-slot=command-input-wrapper]]:border-0 [&_[data-slot=command-input-wrapper]]:bg-accent/5 ${PALETTE_ITEM_STYLES}`,
					items,
					search: searchValue,
				},
				onEmit: {
					RequestedOpen: () => undefined,
					RequestedClose: () => LauncherDirectoryControlMessage.RequestedCloseDialog(),
					Typed: ({ search }) => LauncherDirectoryControlMessage.UpdatedSearchInput({ value: search }),
					Picked: ({ value: picked }) => LauncherDirectoryControlMessage.PickedCommandItem({ value: picked }),
					Highlighted: () => undefined,
				},
				view: (command) => [
					CommandInput(h, command, {
						placeholder:
							projects.length > 0 ? 'Search projects or type a path...' : 'Type a directory path...',
						disabled,
						onKeydown: ({ key }) =>
							key === 'Tab' && firstPath !== null
								? LauncherDirectoryControlMessage.PressedSearchTab()
								: undefined,
					}),
					CommandList(h, command, {
						class: 'max-h-[min(60vh,36rem)]',
						children: [
							CommandEmpty(h, command, {
								class: undefined,
								children: [
									state.status === 'host-required'
										? 'Connect a host to choose a working directory.'
										: 'No matching projects or directories',
								],
							}),
							...groups.map((group) =>
								CommandGroup(h, {
									group: group.id,
									heading: group.heading,
									children: group.rows.map((row) =>
										CommandItem(h, command, {
											value: row.value,
											disabled,
											class: 'flex items-center gap-2 px-4 py-1.5',
											children: [RowIcon(h, row), ...rowLabel(h, row)],
										}).key(row.value),
									),
								}).key(group.id),
							),
						],
					}),
					h.div
						.class('flex gap-4 border-t bg-accent/5 px-3 py-2 text-xs text-muted-foreground')
						.children(
							h.span.children('↑↓ navigate'),
							useFilesystem && h.span.children('Tab complete'),
							h.span.children('↵ select'),
							h.span.children('Esc close'),
						),
				],
			}),
			Button(h, {
				type: 'button',
				variant: 'ghost',
				size: 'sm',
				class: 'h-7 min-w-0 max-w-full gap-1.5 px-2 text-xs normal-case tracking-tight text-foreground hover:text-accent data-[state=open]:border-accent data-[state=open]:bg-accent/10 data-[state=open]:text-accent',
			})
				.attrs({
					'aria-label': 'Working directory',
					title: selectedProject ? `Project: ${selectedProject.name}` : value.trim() || 'Choose directory',
				})
				.disabled(disabled)
				.on('click', LauncherDirectoryControlMessage.ClickedOpenButton())
				.children(
					selectedProject
						? Icon(h, 'FolderGit2', FolderGit2, {
								class: 'size-3.5 shrink-0 text-[var(--terminal-accent)]',
							})
						: Icon(h, 'FolderOpen', FolderOpen, {
								class: 'size-3.5 shrink-0 text-[var(--terminal-accent)]',
							}),
					h.span
						.class('flex min-w-0 items-center')
						.children(
							selectedProject
								? h.span
										.class('truncate group-data-[density=minimal]/tray:hidden')
										.children(selectedProject.name)
								: [
										display.prefix !== '' &&
											h.span
												.class(
													'truncate font-normal group-data-[density=compact]/tray:hidden group-data-[density=minimal]/tray:hidden',
												)
												.children(display.prefix),
										h.span
											.class('truncate group-data-[density=minimal]/tray:hidden')
											.children(
												display.basename ||
													(projects.length > 0
														? 'Choose project or directory'
														: 'Choose directory'),
											),
									],
						),
					Icon(h, 'ChevronDown', ChevronDown, { class: 'size-3.5 shrink-0 opacity-50' }),
				),
		)
	},
})
