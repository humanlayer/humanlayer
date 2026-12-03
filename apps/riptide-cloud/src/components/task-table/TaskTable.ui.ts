import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '@humanlayer/ui/components/avatar.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@humanlayer/ui/components/table.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { formatCompactRelativeTime, formatLocalAbsoluteTime } from '@humanlayer/ui/lib/time-format'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema, Stream } from 'effect'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide'

import type { OrgMember } from '@/hooks/useOrgMembers.ui'
import { type SortColumn, type SortEntry, sortedDirection, sortRows, toggleSorting } from '@/utils/table-sorting'

import { TasksEmptyState } from './TasksEmptyState.ui'

export interface TableTask {
	id: string
	name: string | null
	created_at: string | number | bigint | null
	updated_at: string | number | bigint | null
	resource_owner_user_id: string | null
}

type Timestamp = string | number | bigint | null

const timestampValue = (value: Timestamp): number => {
	if (!value) {
		return 0
	}
	if (typeof value === 'bigint') {
		return Number(value)
	}
	if (typeof value === 'number') {
		return value
	}
	return new Date(value).getTime()
}

const isTimestamp = (value: unknown): value is Timestamp =>
	value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint'

const timestampSortingFn = (a: unknown, b: unknown) =>
	timestampValue(isTimestamp(a) ? a : null) - timestampValue(isTimestamp(b) ? b : null)

const columns: readonly SortColumn<TableTask>[] = [
	{ id: 'name', canSort: true, value: (row) => row.name },
	{ id: 'created_at', canSort: true, value: (row) => row.created_at, sortingFn: timestampSortingFn },
	{ id: 'updated_at', canSort: true, value: (row) => row.updated_at, sortingFn: timestampSortingFn },
	{ id: 'resource_owner_user_id', canSort: false, value: (row) => row.resource_owner_user_id },
]

const headers: readonly { readonly id: string; readonly label: string }[] = [
	{ id: 'name', label: 'Name' },
	{ id: 'created_at', label: 'Created' },
	{ id: 'updated_at', label: 'Updated' },
	{ id: 'resource_owner_user_id', label: 'Owner' },
]

const SortSchema = Schema.Array(Schema.Struct({ id: Schema.String, desc: Schema.Boolean }))

export const TaskTableProps = Schema.Struct({
	tasks: opaque<TableTask[]>(),
	isLoading: Schema.optional(Schema.Boolean),
	className: Schema.optional(Schema.String),
	focusedTaskId: Schema.optional(Schema.NullOr(Schema.String)),
	orgMembers: Schema.optional(opaque<Map<string, OrgMember>>()),
})

// `onFocusTask` (the pointer entered a row), `onBlurTask` (it left), `onClickTask`.
export const TaskTableEvents = UiSchema.TaggedEnum({
	ClickedRow: { task: opaque<TableTask>() },
	EnteredRow: { task: opaque<TableTask>() },
	LeftRow: {},
})

const TaskTableMessage = UiSchema.TaggedEnum({
	ClickedHeader: { columnId: Schema.String, multi: Schema.Boolean },
	ClickedRow: { task: opaque<TableTask>() },
	EnteredRow: { task: opaque<TableTask>() },
	LeftRow: {},
})

type TableProps = typeof TaskTableProps.Type

// Scrolls the focused row into view whenever the focused id changes.
const KeepFocusedRowVisible = Mount.make(
	'cloud/task-table/KeepFocusedRowVisible',
	{ args: { focusedTaskId: Schema.NullOr(Schema.String) } },
	(node: HTMLElement, _args, changes) =>
		changes.pipe(
			Stream.changesWith((left, right) => left.focusedTaskId === right.focusedTaskId),
			Stream.runForEach(({ focusedTaskId }) =>
				Effect.sync(() => {
					if (focusedTaskId) {
						const focusedRow = node.querySelector(`[data-task-id="${focusedTaskId}"]`)
						if (focusedRow) {
							focusedRow.scrollIntoView({ behavior: 'auto', block: 'nearest' })
						}
					}
				}),
			),
			Effect.as(Component.noop),
		),
)

const getUserInitials = (firstName?: string, lastName?: string, email?: string): string => {
	if (firstName || lastName) {
		return `${firstName?.[0] || ''}${lastName?.[0] || ''}`.toUpperCase()
	}
	if (!email) {
		return '?'
	}
	const firstChar = email[0]
	return firstChar === undefined ? '?' : firstChar.toUpperCase()
}

const relativeTimeCell = <Msg>(h: Html.H<Msg>, taskId: string, cellKey: string, value: Timestamp) =>
	TableCell(h, { class: 'py-1.5' })
		.key(cellKey)
		.children(
			value
				? Tooltip(h, {
						key: `${taskId}:${cellKey}`,
						props: { collisionPadding: 0 },
						view: (tooltip) =>
							TooltipSpanTrigger(tooltip, h.span.class('cursor-help text-muted-foreground')).children(
								formatCompactRelativeTime(value),
								TooltipContent(h, tooltip, { children: [formatLocalAbsoluteTime(value)] }),
							),
					})
				: '-',
		)

const nameCell = <Msg>(h: Html.H<Msg>, task: TableTask) => {
	const name = task.name || 'Untitled Task'
	return TableCell(h, { class: 'py-1.5' })
		.key('name')
		.children(
			h.div.class('max-w-[40vw]').children(
				Tooltip(h, {
					key: `${task.id}:name`,
					props: { collisionPadding: 0 },
					view: (tooltip) =>
						TooltipSpanTrigger(
							tooltip,
							h.span.class('block truncate cursor-help font-medium text-terminal-accent'),
						).children(
							name,
							TooltipContent(h, tooltip, { class: 'max-w-[600px]', children: [h.span.children(name)] }),
						),
				}),
			),
		)
}

const ownerCell = <Msg>(h: Html.H<Msg>, task: TableTask, orgMembers: Map<string, OrgMember> | undefined) => {
	const cell = TableCell(h, { class: 'py-1.5' }).key('owner')
	const userId = task.resource_owner_user_id
	if (!userId || !orgMembers) {
		return cell.children(h.span.class('text-muted-foreground').children('-'))
	}
	const member = orgMembers.get(userId)
	if (!member) {
		return cell.children(h.span.class('text-muted-foreground text-xs truncate').children(userId.slice(0, 8)))
	}
	const fullName = [member.firstName, member.lastName].filter(Boolean).join(' ') || member.email
	const initials = getUserInitials(member.firstName, member.lastName, member.email)
	return cell.children(
		h.div.class('flex items-center gap-2 min-w-0').children(
			Avatar(h, {
				key: `${task.id}:avatar`,
				props: { src: member.profilePictureUrl ?? '' },
				view: (avatar) =>
					AvatarRoot(h, avatar, { class: 'h-5 w-5 shrink-0' }).children(
						AvatarImage(h, avatar, { alt: fullName }),
						AvatarFallback(h, avatar, { class: 'text-[10px]' })?.children(initials),
					),
			}),
			Tooltip(h, {
				key: `${task.id}:owner`,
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

const sortIcon = <Msg>(h: Html.H<Msg>, sorted: false | 'asc' | 'desc') => {
	if (sorted === 'asc') {
		return Icon(h, 'ArrowUp', ArrowUp, { class: 'h-3 w-3' })
	}
	if (sorted === 'desc') {
		return Icon(h, 'ArrowDown', ArrowDown, { class: 'h-3 w-3' })
	}
	return Icon(h, 'ArrowUpDown', ArrowUpDown, { class: 'h-3 w-3 opacity-50' })
}

// Draw it as `TaskTable(h, { props: { tasks, ... }, onEmit: { ClickedRow: ({ task }) => ..., EnteredRow: ..., LeftRow: ... } })`.
export const TaskTable = Html.component({
	name: 'TaskTable',
	props: TaskTableProps,
	model: Schema.Struct({ sorting: SortSchema }),
	message: TaskTableMessage,
	events: TaskTableEvents,
}).make({
	init: () => ({ sorting: [{ id: 'updated_at', desc: true }] satisfies readonly SortEntry[] }),
	update: {
		ClickedHeader: ($, { columnId, multi }) => {
			const column = columns.find((candidate) => candidate.id === columnId)
			return column
				? $.evolve({ sorting: toggleSorting(column, $.props.tasks, $.model.sorting, multi) })
				: $.model
		},
		ClickedRow: ($, { task }) => $.emit(TaskTableEvents.ClickedRow({ task })),
		EnteredRow: ($, { task }) => $.emit(TaskTableEvents.EnteredRow({ task })),
		LeftRow: ($) => $.emit(TaskTableEvents.LeftRow()),
	},
	view: (h, model) => {
		const props: TableProps = h.props
		const { tasks, focusedTaskId } = props

		if (props.isLoading) {
			return h.div
				.class('flex flex-col items-center justify-center p-8 gap-3')
				.children(
					SyncGridAnimation(h, { variant: 'snake', size: 'md', speed: 120, class: 'text-muted-foreground' }),
					h.p.class('text-sm text-muted-foreground').children('Loading tasks...'),
				)
		}

		if (tasks.length === 0) {
			return TasksEmptyState(h)
		}

		const rows = sortRows(columns, tasks, model.sorting)

		return h.div
			.class(cn('overflow-auto', props.className))
			.onMount(KeepFocusedRowVisible({ focusedTaskId: focusedTaskId ?? null }))
			.children(
				Table(h).children(
					TableHeader(h).children(
						TableRow(h).children(
							headers.map(({ id, label }) => {
								const column = columns.find((candidate) => candidate.id === id)
								const canSort = column?.canSort === true
								const head = TableHead(h, {
									class: canSort ? 'cursor-pointer select-none' : undefined,
								}).key(id)
								return (
									canSort
										? head.on('click', (click) =>
												TaskTableMessage.ClickedHeader({ columnId: id, multi: click.shift }),
											)
										: head
								).children(
									h.div
										.class('flex items-center gap-1')
										.children(
											label,
											canSort &&
												h.span
													.class('text-muted-foreground')
													.children(sortIcon(h, sortedDirection(model.sorting, id))),
										),
								)
							}),
						),
					),
					TableBody(h).children(
						rows.map((task) => {
							const isFocused = focusedTaskId === task.id
							return TableRow(h, {
								class: cn(
									'cursor-pointer transition-colors duration-200 border-l-2! border-b-0',
									isFocused
										? ['border-l-[var(--terminal-accent)]!', 'bg-accent/10']
										: ['border-l-transparent!', 'hover:bg-accent/10'],
								),
							})
								.key(task.id)
								.attr('data-task-id', task.id)
								.on('click', TaskTableMessage.ClickedRow({ task }))
								.on('mouseenter', TaskTableMessage.EnteredRow({ task }))
								.on('mouseleave', TaskTableMessage.LeftRow())
								.children(
									nameCell(h, task),
									relativeTimeCell(h, task.id, 'created', task.created_at),
									relativeTimeCell(h, task.id, 'updated', task.updated_at),
									ownerCell(h, task, props.orgMembers),
								)
						}),
					),
				),
			)
	},
})
