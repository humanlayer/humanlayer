import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '@humanlayer/ui/components/avatar.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuTrigger,
} from '@humanlayer/ui/components/context-menu.ui'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from '@humanlayer/ui/components/dropdown-menu.ui'
import { UnreadBullet } from '@humanlayer/ui/components/sidebar/status-indicators.ui'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@humanlayer/ui/components/table.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { formatCompactRelativeTime, formatLocalAbsoluteTime } from '@humanlayer/ui/lib/time-format'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Archive, Link as LinkIcon, MoreHorizontal, Settings } from 'lucide'

import { hrefOf, navigate, readRouter } from '@/effect-ui/router.ui'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { type CommandPaletteAction, registerOrUpdate, unregister } from '@/hooks/useCommandPaletteAction.ui'
import { keybindingDisplaysStream, readKeybindingDisplays } from '@/hooks/useKeybindingDisplays.ui'
import type { OrgMember } from '@/hooks/useOrgMembers.ui'
import { hotkeysCatalog, type KeybindingDisplays, type ShortcutDisplay } from '@/hotkeysCatalog'
import { copyTaskDeepLink } from '@/utils/sharing-links'

import { cn } from '../../lib/utils'
import { TaskLabelCell } from './TaskLabelCell.ui'
import { TasksEmptyState } from './TasksEmptyState.ui'
import { TaskStatusIndicator } from './TaskStatusIndicator.ui'

export interface TableTask {
	id: string
	name: string
	lastActivityAt: string
	sessionCount?: number
	created_at?: number | string
	/** Whether this task is archived */
	archived?: boolean
	/** Whether this task is a draft (not yet launched) */
	is_draft?: boolean
	/** Whether this task is shared with the org */
	isSharedWithOrg?: boolean
	/** Whether the current user owns this task */
	isOwner?: boolean
	/** Owner user ID for displaying owner info */
	resource_owner_user_id?: string | null
	/** True if any owned session within this task is currently unread */
	isUnread?: boolean
}

export type TaskFocusCursor = 'task-draft' | 'archived-task'

/**
 * Exactly one focus mode per table: store-backed rows subscribe to the focus
 * store per cursor; controlled focus is for list views and demos that own the
 * focused id themselves (`null` = controlled with nothing focused).
 */
export type TaskTableFocus =
	| { mode: 'store'; cursor: TaskFocusCursor }
	| { mode: 'controlled'; focusedTaskId: string | null }

const COPY_DEEP_LINK_ITEM = 'copy-deep-link'
const ARCHIVE_ITEM = 'archive'
const MANAGE_PERMISSIONS_ITEM = 'manage-permissions'
const CREATE_SESSION_ITEM = 'create-session'

const TaskFocusCursorSchema = Schema.Literals(['task-draft', 'archived-task'])

// The palette's `icon` is a React component until the palette is ported: the caller passes them in.
type PaletteIcon = CommandPaletteAction['icon']
export interface TaskTablePaletteIcons {
	readonly archive: PaletteIcon
	readonly link: PaletteIcon
}

export interface TaskTableGroup {
	readonly id: string
	readonly title: string
	readonly taskIds: readonly string[]
}

export const getUserInitials = (firstName?: string, lastName?: string, email?: string): string => {
	if (firstName || lastName) {
		return `${firstName?.[0] || ''}${lastName?.[0] || ''}`.toUpperCase()
	}
	return email ? (email[0]?.toUpperCase() ?? '?') : '?'
}

// `<Link to={isDraft ? '/tasks/new' : '/tasks/$taskId'} ...>` of the name column.
const taskLinkOptions = (taskId: string, isDraft: boolean) =>
	isDraft
		? ({ to: '/tasks/new', params: {}, search: { draftId: taskId } } as const)
		: ({ to: '/tasks/$taskId', params: { taskId }, search: {} } as const)

const isPlainLeftClick = (click: {
	readonly button: number
	readonly ctrl: boolean
	readonly meta: boolean
	readonly shift: boolean
	readonly alt: boolean
}) => click.button === 0 && !click.ctrl && !click.meta && !click.shift && !click.alt

// The link's click: an in-app navigation.
const GoToTaskLink = Command.make(
	'app/task-table/GoToTaskLink',
	{ args: { taskId: Schema.String, isDraft: Schema.Boolean } },
	({ taskId, isDraft }) => navigate(taskLinkOptions(taskId, isDraft)).pipe(Effect.as(Component.noop)),
)

// The menu's "Copy task deep link" item.
const CopyTaskDeepLink = Command.make(
	'app/task-table/CopyTaskDeepLink',
	{ args: { taskId: Schema.String } },
	({ taskId }) => Effect.promise(() => copyTaskDeepLink(taskId)).pipe(Effect.as(Component.noop)),
)

// `<Link preload="viewport">`: load the target route's code and data once the link is within 100px of the viewport.
const PreloadTaskLink = Mount.makeStream(
	'PreloadTaskLink',
	{ args: { taskId: Schema.String, isDraft: Schema.Boolean } },
	(node: HTMLAnchorElement, args) =>
		Stream.callback<Component.Noop>(
			Effect.fnUntraced(function* () {
				yield* Effect.acquireRelease(
					Effect.sync(() => {
						const observer = new IntersectionObserver(
							(entries) => {
								if (!entries.some((entry) => entry.isIntersecting)) {
									return
								}
								observer.disconnect()
								void readRouter()
									.preloadRoute(taskLinkOptions(args.taskId, args.isDraft))
									.then(
										() => undefined,
										() => undefined,
									)
							},
							{ rootMargin: '100px' },
						)
						observer.observe(node)
						return observer
					}),
					(observer) => Effect.sync(() => observer.disconnect()),
				)
			}),
		),
)

// Scrolls the row the keyboard focused into view. The React effect was mount-scoped, as the focus mode is fixed for
// the life of a table; a controlled table does nothing.
const KeepFocusedRowVisible = Mount.makeStream(
	'KeepFocusedRowVisible',
	{ args: { storeCursor: Schema.NullOr(TaskFocusCursorSchema) } },
	(node: HTMLElement, args) =>
		Stream.callback<Component.Noop>(
			Effect.fnUntraced(function* () {
				const cursor = args.storeCursor
				if (cursor === null) {
					return
				}
				yield* Effect.acquireRelease(
					Effect.sync(() =>
						useFocusStore.subscribe((state, previousState) => {
							const nextId =
								cursor === 'archived-task' ? state.focusedArchivedTaskId : state.focusedTaskDraftId
							const previousId =
								cursor === 'archived-task'
									? previousState.focusedArchivedTaskId
									: previousState.focusedTaskDraftId
							if (state.focusSource !== 'keyboard' || !nextId || nextId === previousId) {
								return
							}
							const focusedRow = Array.from(node.querySelectorAll<HTMLElement>('[data-task-id]')).find(
								(row) => row.dataset.taskId === nextId,
							)
							focusedRow?.scrollIntoView({ behavior: 'instant', block: 'nearest' })
						}),
					),
					(stop) => Effect.sync(stop),
				)
			}),
		),
)

export const TaskTableRowProps = Schema.Struct({
	task: opaque<TableTask>(),
	// The store cursor the row follows (the React `WiredTaskTableRow`); left out, `isFocused` is the caller's.
	focusCursor: Schema.optional(TaskFocusCursorSchema),
	isFocused: Schema.Boolean,
	hideLiveIndicators: Schema.Boolean,
	hideActionMenu: Schema.Boolean,
	// The React handler props were nullable: their presence is a boolean, and the handlers are the parent's.
	canArchive: Schema.Boolean,
	canCreateSession: Schema.Boolean,
	canManagePermissions: Schema.Boolean,
	// Given (even empty), the Owner column is drawn.
	orgMembers: Schema.optional(opaque<Map<string, OrgMember>>()),
	paletteIcons: Schema.optional(opaque<TaskTablePaletteIcons>()),
})

// `onRowClick`, `onRowMouseEnter`, `onRowMouseLeave`, `onArchiveTask`, `onCreateSession` and `onManagePermissions`.
export const TaskTableRowEvents = UiSchema.TaggedEnum({
	ClickedRow: {},
	EnteredRow: {},
	LeftRow: {},
	RequestedArchiveTask: {},
	RequestedCreateSession: {},
	RequestedManagePermissions: {},
})

const TaskTableRowMessage = UiSchema.TaggedEnum({
	ClickedRow: {},
	EnteredRow: {},
	LeftRow: {},
	ChangedFocus: { isFocused: Schema.Boolean },
	ChangedKeybindingDisplays: { displays: opaque<KeybindingDisplays>() },
	ClickedTaskLink: {},
	RequestedArchive: {},
	RequestedCopyUrl: {},
	PickedActionMenuItem: { value: Schema.String },
	PickedContextMenuItem: { value: Schema.String },
})

type RowMessage = typeof TaskTableRowMessage.Type
type RowProps = typeof TaskTableRowProps.Type

const isFocusedIn = (state: ReturnType<typeof useFocusStore.getState>, cursor: TaskFocusCursor, taskId: string) =>
	cursor === 'archived-task' ? state.focusedArchivedTaskId === taskId : state.focusedTaskDraftId === taskId

interface PaletteSpec {
	readonly id: string
	readonly label: string
	readonly icon: keyof TaskTablePaletteIcons
	readonly shortcut: ShortcutDisplay
	readonly enabled: boolean
	readonly message: RowMessage
}

const rowIsFocused = (props: RowProps, model: { readonly isFocused: boolean }) =>
	props.focusCursor === undefined ? props.isFocused : model.isFocused

// The actions the row registers while it is the focused one, in the order the hooks ran.
const paletteSpecs = (
	props: RowProps,
	model: { readonly isFocused: boolean; readonly displays: KeybindingDisplays },
): readonly PaletteSpec[] => {
	const isFocused = rowIsFocused(props, model)
	return [
		{
			id: 'archive-task',
			label: 'Archive Task',
			icon: 'archive',
			shortcut: model.displays.archive,
			enabled: isFocused && !props.hideActionMenu && props.task.isOwner !== false && props.canArchive,
			message: TaskTableRowMessage.RequestedArchive(),
		},
		{
			id: 'copy-task-url',
			label: 'Copy Task URL',
			icon: 'link',
			shortcut: hotkeysCatalog.global.shortcuts.copyPrimaryUrl.display,
			// Drafts have no `/tasks/$taskId` route until launched.
			enabled: isFocused && !props.task.is_draft,
			message: TaskTableRowMessage.RequestedCopyUrl(),
		},
	]
}

// `useCommandPaletteAction(action)`: registered for as long as the Subscription is declared (its key holds the shortcut,
// the one thing that changes), and picking it sends the row the message that the menu item sends.
const paletteActionStream = (spec: PaletteSpec, icon: PaletteIcon): Stream.Stream<RowMessage> =>
	Stream.callback<RowMessage>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const token = Symbol(spec.id)
				registerOrUpdate(token, {
					id: spec.id,
					label: spec.label,
					icon,
					shortcut: spec.shortcut,
					enabled: true,
					onSelect: () => {
						Queue.offerUnsafe(queue, spec.message)
					},
				})
				return () => unregister(token, spec.id)
			}),
			(stop) => Effect.sync(stop),
		),
	)

const relativeTimeCell = <Msg>(h: Html.H<Msg>, key: string, value: number | string | null | undefined) =>
	TableCell(h).children(
		value
			? Tooltip(h, {
					key,
					props: { collisionPadding: 0 },
					view: (tooltip) =>
						TooltipSpanTrigger(tooltip, h.span.class('cursor-help text-muted-foreground')).children(
							formatCompactRelativeTime(value),
							TooltipContent(h, tooltip, { children: [formatLocalAbsoluteTime(value)] }),
						),
				})
			: '-',
	)

const ownerCell = <Msg>(h: Html.H<Msg>, task: TableTask, orgMembers: Map<string, OrgMember>) => {
	const userId = task.resource_owner_user_id
	if (!userId) {
		return TableCell(h).children(h.span.class('text-muted-foreground').children('-'))
	}
	const member = orgMembers.get(userId)
	if (!member) {
		return TableCell(h).children(
			h.span.class('text-muted-foreground text-xs truncate').children(userId.slice(0, 8)),
		)
	}
	const fullName = [member.firstName, member.lastName].filter(Boolean).join(' ') || member.email
	const initials = getUserInitials(member.firstName, member.lastName, member.email)
	return TableCell(h).children(
		h.div.class('flex items-center gap-2 min-w-0').children(
			Avatar(h, {
				key: 'owner',
				props: { src: member.profilePictureUrl ?? '' },
				view: (avatar) =>
					AvatarRoot(h, avatar, { class: 'h-5 w-5 shrink-0' }).children(
						AvatarImage(h, avatar, { alt: fullName }),
						AvatarFallback(h, avatar, { class: 'text-[10px]' })?.children(initials),
					),
			}),
			Tooltip(h, {
				key: 'owner-name',
				props: { collisionPadding: 0 },
				view: (tooltip) =>
					TooltipSpanTrigger(tooltip, h.span.class('text-sm truncate cursor-help')).children(
						fullName,
						TooltipContent(h, tooltip, { children: [fullName] }),
					),
			}),
		),
	)
}

const TaskTableRowDef = Html.component({
	name: 'TaskTableRow',
	props: TaskTableRowProps,
	model: Schema.Struct({ isFocused: Schema.Boolean, displays: opaque<KeybindingDisplays>() }),
	message: TaskTableRowMessage,
	events: TaskTableRowEvents,
	restore: false,
})

// One table row, store-backed when it has a `focusCursor` so cursor movement updates only the old and new rows.
// Draw it as `TaskTableRow(h, { key: task.id, props, onEmit: { ...the row's events } })`.
export const TaskTableRow = TaskTableRowDef.make({
	init: ({ props }) => ({
		isFocused:
			props.focusCursor === undefined
				? false
				: isFocusedIn(useFocusStore.getState(), props.focusCursor, props.task.id),
		displays: readKeybindingDisplays(),
	}),
	update: {
		ClickedRow: ($) => $.emit(TaskTableRowEvents.ClickedRow()),
		EnteredRow: ($) => $.emit(TaskTableRowEvents.EnteredRow()),
		LeftRow: ($) => $.emit(TaskTableRowEvents.LeftRow()),
		ChangedFocus: ($, { isFocused }) => $.evolve({ isFocused }),
		ChangedKeybindingDisplays: ($, { displays }) => $.evolve({ displays }),
		ClickedTaskLink: ($) =>
			$.run(GoToTaskLink.make({ taskId: $.props.task.id, isDraft: $.props.task.is_draft === true })),
		RequestedArchive: ($) => $.emit(TaskTableRowEvents.RequestedArchiveTask()),
		RequestedCopyUrl: ($) => $.run(CopyTaskDeepLink.make({ taskId: $.props.task.id })),
		PickedActionMenuItem: ($, { value }) => {
			if (value === COPY_DEEP_LINK_ITEM) {
				return $.run(CopyTaskDeepLink.make({ taskId: $.props.task.id }))
			}
			if (value === ARCHIVE_ITEM) {
				return $.emit(TaskTableRowEvents.RequestedArchiveTask())
			}
			if (value === MANAGE_PERMISSIONS_ITEM) {
				return $.emit(TaskTableRowEvents.RequestedManagePermissions())
			}
			return $.model
		},
		PickedContextMenuItem: ($, { value }) =>
			value === CREATE_SESSION_ITEM ? $.emit(TaskTableRowEvents.RequestedCreateSession()) : $.model,
	},
	subscriptions: ({ props, model }) => [
		props.focusCursor !== undefined &&
			Subscription.make('focused', [props.focusCursor, props.task.id], ([cursor, taskId]) =>
				zustandStream(useFocusStore, (state) => isFocusedIn(state, cursor, taskId)).pipe(
					Stream.map((isFocused) => TaskTableRowMessage.ChangedFocus({ isFocused })),
				),
			),
		Subscription.make(
			'keybinding-displays',
			keybindingDisplaysStream().pipe(
				Stream.map((displays) => TaskTableRowMessage.ChangedKeybindingDisplays({ displays })),
			),
		),
		...paletteSpecs(props, model).map(
			(spec) =>
				spec.enabled &&
				Subscription.make(`palette:${spec.id}`, [JSON.stringify(spec.shortcut)], () =>
					paletteActionStream(spec, props.paletteIcons?.[spec.icon]),
				),
		),
	],
	view: (h, model) => {
		const props: RowProps = h.props
		const { task, hideLiveIndicators, hideActionMenu } = props
		const isFocused = rowIsFocused(props, model)
		const isDraft = task.is_draft === true
		const name = task.name || 'Untitled Task'

		const titleClick = (click: Parameters<typeof isPlainLeftClick>[0]) =>
			isPlainLeftClick(click) ? TaskTableRowMessage.ClickedTaskLink() : undefined

		const nameCell = TableCell(h).children(
			h.div.class('max-w-[40vw]').children(
				h.a
					.attr('href', hrefOf(taskLinkOptions(task.id, isDraft)))
					.class('block truncate font-medium no-underline')
					// React's `stopPropagation()` on the link keeps the row's click off it: the innermost handler wins here, and the tooltip's trigger has one of its own, so the navigation sits on the trigger too.
					.on('click', titleClick, { preventDefault: true })
					.onMount(PreloadTaskLink({ taskId: task.id, isDraft }))
					.children(
						Tooltip(h, {
							key: 'name',
							props: { collisionPadding: 0 },
							view: (tooltip) =>
								TooltipSpanTrigger(
									tooltip,
									h.span.class('cursor-help').on('click', titleClick, { preventDefault: true }),
								).children(
									name,
									TooltipContent(h, tooltip, {
										class: 'max-w-[600px]',
										children: [h.span.children(name)],
									}),
								),
						}),
					),
			),
		)

		const sessionsCell = TableCell(h).children(
			h.span.class('text-muted-foreground').children(String(task.sessionCount ?? 0)),
		)

		const showShareOption = props.canManagePermissions && task.isOwner !== false
		const showArchiveOption = task.isOwner !== false
		const isShared = task.isSharedWithOrg === true

		const menuItems = [
			isShared && { value: COPY_DEEP_LINK_ITEM, label: 'Copy task deep link' },
			showArchiveOption && { value: ARCHIVE_ITEM, label: 'Archive' },
			showShareOption && { value: MANAGE_PERMISSIONS_ITEM, label: 'Manage Permissions' },
		].filter((item) => item !== false)

		const actionMenuCell = DropdownMenu(h, {
			props: { items: menuItems, align: 'end' },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => undefined,
				Picked: ({ value }) => TaskTableRowMessage.PickedActionMenuItem({ value }),
			},
			view: (menu) =>
				TableCell(h, { class: 'w-[40px] pr-4' }).children(
					DropdownMenuContent(h, menu, {
						children: [
							isShared &&
								DropdownMenuItem(h, menu, {
									value: COPY_DEEP_LINK_ITEM,
									class: 'group cursor-pointer',
									children: [
										Icon(h, 'Link', LinkIcon, {
											class: 'h-4 w-4 mr-2 group-hover:text-background group-focus:text-accent-foreground',
										}),
										h.span.class('group-hover:text-background').children('Copy task deep link'),
									],
								}).key(COPY_DEEP_LINK_ITEM),
							isShared &&
								(showArchiveOption || showShareOption) &&
								DropdownMenuSeparator(h, menu).key('separator'),
							showArchiveOption &&
								DropdownMenuItem(h, menu, {
									value: ARCHIVE_ITEM,
									class: 'group cursor-pointer',
									children: [
										Icon(h, 'Archive', Archive, {
											class: 'h-4 w-4 mr-2 group-focus:text-accent-foreground',
										}),
										'Archive',
									],
								}).key(ARCHIVE_ITEM),
							showShareOption &&
								DropdownMenuItem(h, menu, {
									value: MANAGE_PERMISSIONS_ITEM,
									class: 'group cursor-pointer',
									children: [
										Icon(h, 'Settings', Settings, {
											class: 'h-4 w-4 mr-2 group-focus:text-accent-foreground',
										}),
										'Manage Permissions',
									],
								}).key(MANAGE_PERMISSIONS_ITEM),
						],
					}),
					DropdownMenuTrigger(
						menu,
						Button(h, { variant: 'ghost', size: 'icon', class: 'h-6 w-6 cursor-pointer' })
							.attr('aria-label', 'Task actions')
							// React's `stopPropagation()` on the trigger's click: a handler of any kind keeps the row's click off it.
							.on('click', () => undefined),
					).children(
						Icon(h, 'Ellipsis', MoreHorizontal, {
							class: 'h-3.5 w-3.5 text-accent hover:text-accent/80 transition-colors',
						}),
					),
				),
		})

		const tableRow = TableRow(h, {
			class: cn(
				'cursor-pointer transition-colors duration-200 border-l-2! border-b-0',
				isFocused
					? ['border-l-[var(--terminal-accent)]!', 'bg-accent/10']
					: ['border-l-transparent!', 'hover:bg-transparent!'],
			),
		})
			.attr('data-task-id', task.id)
			.on('click', TaskTableRowMessage.ClickedRow())
			.on('mouseenter', TaskTableRowMessage.EnteredRow())
			.on('mouseleave', TaskTableRowMessage.LeftRow())
			.children(
				TableCell(h, { class: 'relative w-4 pr-4 pl-12 align-middle' }).children(
					task.isUnread &&
						h.span
							.class('absolute left-6 top-1/2 -translate-y-1/2 inline-flex items-center justify-center')
							.children(UnreadBullet(h)),
					h.div
						.class('flex items-center justify-center')
						.children(!hideLiveIndicators && TaskStatusIndicator(h, { props: { taskId: task.id } })),
				),
				nameCell,
				TableCell(h).children(
					isDraft
						? h.span.class('text-xs text-muted-foreground').children('Draft')
						: !hideLiveIndicators && TaskLabelCell(h, { props: { taskId: task.id } }),
				),
				props.orgMembers && ownerCell(h, task, props.orgMembers),
				sessionsCell,
				relativeTimeCell(h, 'created', task.created_at),
				relativeTimeCell(h, 'updated', task.lastActivityAt),
				!hideActionMenu && actionMenuCell,
			)

		if (!props.canCreateSession || isDraft) {
			return tableRow
		}

		return ContextMenu(h, {
			key: 'context-menu',
			props: { items: [{ value: CREATE_SESSION_ITEM, label: 'Create Session' }] },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => undefined,
				Picked: ({ value }) => TaskTableRowMessage.PickedContextMenuItem({ value }),
			},
			view: (contextMenu) =>
				h.div.class('contents').children(
					ContextMenuContent(h, contextMenu, {
						class: 'w-fit',
						children: [
							ContextMenuItem(h, contextMenu, {
								value: CREATE_SESSION_ITEM,
								class: 'whitespace-nowrap',
							}).children('Create Session'),
						],
					}),
					ContextMenuTrigger(h, contextMenu, tableRow),
				),
		})
	},
})

// `onRowClick`, `onRowMouseEnter`, `onRowMouseLeave`, `onArchiveTask`, `onCreateSession` and `onManagePermissions`.
// Events carry the task's id: the caller looks the `TableTask` up in the list it passed.
export const TaskTableEvents = UiSchema.TaggedEnum({
	ClickedRow: { taskId: Schema.String },
	EnteredRow: { taskId: Schema.String },
	LeftRow: {},
	RequestedArchiveTask: { taskId: Schema.String },
	RequestedCreateSession: { taskId: Schema.String },
	RequestedManagePermissions: { taskId: Schema.String },
})

export const TaskTableProps = Schema.Struct({
	tasks: opaque<TableTask[]>(),
	// Optional row groups. Left out, the table keeps the flat layout.
	groups: Schema.optional(opaque<ReadonlyArray<TaskTableGroup>>()),
	focus: opaque<TaskTableFocus>(),
	className: Schema.optional(Schema.String),
	hideLiveIndicators: Schema.Boolean,
	hideActionMenu: Schema.Boolean,
	// The React handler props were nullable: their presence is a boolean, and the handlers are the caller's.
	canArchive: Schema.Boolean,
	canCreateSession: Schema.Boolean,
	canManagePermissions: Schema.Boolean,
	orgMembers: Schema.optional(opaque<Map<string, OrgMember>>()),
	paletteIcons: Schema.optional(opaque<TaskTablePaletteIcons>()),
})

const TaskTableMessage = UiSchema.TaggedEnum({
	ClickedRow: { taskId: Schema.String },
	EnteredRow: { taskId: Schema.String },
	LeftRow: {},
	RequestedArchiveRowTask: { taskId: Schema.String },
	RequestedCreateRowSession: { taskId: Schema.String },
	RequestedManageRowPermissions: { taskId: Schema.String },
})

type TableProps = typeof TaskTableProps.Type

const columnHeaders = (hasOwner: boolean) =>
	hasOwner ? ['Name', 'Owner', 'Sessions', 'Created', 'Updated'] : ['Name', 'Sessions', 'Created', 'Updated']

// Draw it as `TaskTable(h, { props, onEmit: { ...the table's events } })`.
export const TaskTable = Html.component({
	name: 'TaskTable',
	props: TaskTableProps,
	model: Schema.Struct({}),
	message: TaskTableMessage,
	events: TaskTableEvents,
}).make({
	init: () => ({}),
	update: {
		ClickedRow: ($, { taskId }) => $.emit(TaskTableEvents.ClickedRow({ taskId })),
		EnteredRow: ($, { taskId }) => $.emit(TaskTableEvents.EnteredRow({ taskId })),
		LeftRow: ($) => $.emit(TaskTableEvents.LeftRow()),
		RequestedArchiveRowTask: ($, { taskId }) => $.emit(TaskTableEvents.RequestedArchiveTask({ taskId })),
		RequestedCreateRowSession: ($, { taskId }) => $.emit(TaskTableEvents.RequestedCreateSession({ taskId })),
		RequestedManageRowPermissions: ($, { taskId }) =>
			$.emit(TaskTableEvents.RequestedManagePermissions({ taskId })),
	},
	view: (h) => {
		const props: TableProps = h.props
		const { tasks, groups, focus, hideActionMenu, hideLiveIndicators } = props

		if (tasks.length === 0 && !groups) {
			return TasksEmptyState(h)
		}

		const headers = columnHeaders(props.orgMembers !== undefined)
		const columnCount = headers.length + 2 + (hideActionMenu ? 0 : 1)
		const tasksById = new Map(tasks.map((task) => [task.id, task]))

		const rowEvents = (task: TableTask) => ({
			ClickedRow: () => TaskTableMessage.ClickedRow({ taskId: task.id }),
			EnteredRow: () => TaskTableMessage.EnteredRow({ taskId: task.id }),
			LeftRow: () => TaskTableMessage.LeftRow(),
			RequestedArchiveTask: () => TaskTableMessage.RequestedArchiveRowTask({ taskId: task.id }),
			RequestedCreateSession: () => TaskTableMessage.RequestedCreateRowSession({ taskId: task.id }),
			RequestedManagePermissions: () => TaskTableMessage.RequestedManageRowPermissions({ taskId: task.id }),
		})

		const renderRow = (task: TableTask, key: string) =>
			TaskTableRow(h, {
				key,
				props: {
					task,
					focusCursor: focus.mode === 'store' ? focus.cursor : undefined,
					isFocused: focus.mode === 'controlled' && focus.focusedTaskId === task.id,
					hideLiveIndicators,
					hideActionMenu,
					canArchive: props.canArchive,
					canCreateSession: props.canCreateSession,
					canManagePermissions: props.canManagePermissions,
					orgMembers: props.orgMembers,
					paletteIcons: props.paletteIcons,
				},
				onEmit: rowEvents(task),
			})

		const groupRows = (group: TaskTableGroup) => {
			const rows = group.taskIds.flatMap((taskId) => {
				const task = tasksById.get(taskId)
				return task ? [task] : []
			})
			const header = TableRow(h, { class: 'hover:bg-muted/40' })
				.key(`${group.id}:header`)
				.children(
					TableCell(h, { class: 'bg-muted/30 py-2 font-semibold' })
						.attr('colspan', String(columnCount))
						.children(
							group.title,
							h.span
								.class('ml-2 text-xs font-normal text-muted-foreground')
								.children(String(rows.length)),
						),
				)
			const emptyRow = TableRow(h, { class: 'hover:bg-transparent' })
				.key(`${group.id}:empty`)
				.children(
					TableCell(h, { class: 'py-5 text-center text-sm text-muted-foreground' })
						.attr('colspan', String(columnCount))
						.children('No tasks'),
				)
			const body = rows.length > 0 ? rows.map((task) => renderRow(task, `${group.id}:${task.id}`)) : [emptyRow]
			return [header, ...body]
		}

		return h.div
			.class(cn('overflow-auto', props.className))
			.onMount(KeepFocusedRowVisible({ storeCursor: focus.mode === 'store' ? focus.cursor : null }))
			.children(
				Table(h).children(
					TableHeader(h).children(
						TableRow(h).children(
							TableHead(h, { class: 'w-fit' }),
							headers.flatMap((header, index) => [
								TableHead(h).key(header).children(header),
								index === 0 && TableHead(h).key('step').children('Step'),
							]),
							!hideActionMenu && TableHead(h, { class: 'w-[40px]' }),
						),
					),
					TableBody(h).children(
						groups ? groups.flatMap(groupRows) : tasks.map((task) => renderRow(task, task.id)),
					),
				),
			)
	},
})
