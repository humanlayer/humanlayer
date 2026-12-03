import { Command, Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@humanlayer/ui/components/table.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema, Stream } from 'effect'
import { ArrowDown, ArrowUp, ArrowUpDown, MessageSquare } from 'lucide'

import { navigate } from '@/effect-ui/router.ui'
import { type DocumentType, DocumentTypeBadge, VALID_DOCUMENT_TYPES } from '@/utils/document-types.ui'
import { formatTimestamp } from '@/utils/formatting'
import { type SortColumn, type SortEntry, sortedDirection, sortRows, toggleSorting } from '@/utils/table-sorting'

import { ArtifactsEmptyState } from './ArtifactsEmptyState.ui'

export interface TableArtifact {
	id: string
	file_name: string
	task_id: string | null
	task_slug: string | null
	task_name?: string | null
	last_updated_at: string | number | bigint | null
	frontmatter: Record<string, unknown> | string | null | undefined
	comment_count?: number
	is_deleted?: boolean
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

const columns: readonly SortColumn<TableArtifact>[] = [
	{ id: 'task_slug', canSort: true, value: (row) => row.task_slug },
	{ id: 'file_name', canSort: true, value: (row) => row.file_name },
	{ id: 'frontmatter', canSort: false, value: (row) => row.frontmatter },
	{ id: 'comment_count', canSort: true, value: (row) => row.comment_count },
	{
		id: 'last_updated_at',
		canSort: true,
		value: (row) => row.last_updated_at,
		sortingFn: (a, b) => timestampValue(isTimestamp(a) ? a : null) - timestampValue(isTimestamp(b) ? b : null),
	},
]

const headers: readonly { readonly id: string; readonly label: string }[] = [
	{ id: 'task_slug', label: 'Task' },
	{ id: 'file_name', label: 'Filename' },
	{ id: 'frontmatter', label: 'Type' },
	{ id: 'comment_count', label: 'Comments' },
	{ id: 'last_updated_at', label: 'Updated' },
]

const SortSchema = Schema.Array(Schema.Struct({ id: Schema.String, desc: Schema.Boolean }))

export const ArtifactTableProps = Schema.Struct({
	artifacts: opaque<TableArtifact[]>(),
	isLoading: Schema.optional(Schema.Boolean),
	className: Schema.optional(Schema.String),
	focusedArtifactId: Schema.optional(Schema.NullOr(Schema.String)),
})

// `onFocusArtifact` (the pointer entered a row), `onBlurArtifact` (it left).
export const ArtifactTableEvents = UiSchema.TaggedEnum({
	EnteredRow: { artifact: opaque<TableArtifact>() },
	LeftRow: {},
})

const ArtifactTableMessage = UiSchema.TaggedEnum({
	ClickedHeader: { columnId: Schema.String, multi: Schema.Boolean },
	ClickedRow: { artifactId: Schema.String },
	EnteredRow: { artifact: opaque<TableArtifact>() },
	LeftRow: {},
})

type TableProps = typeof ArtifactTableProps.Type

// The row's click: an in-app navigation to the artifact.
const GoToArtifact = Command.make(
	'cloud/artifact-table/GoToArtifact',
	{ args: { artifactId: Schema.String } },
	({ artifactId }) =>
		navigate({ to: '/artifacts/$artifactId', params: { artifactId } }).pipe(Effect.as(Component.noop)),
)

// Scrolls the focused row into view whenever the focused id changes.
const KeepFocusedRowVisible = Mount.make(
	'cloud/artifact-table/KeepFocusedRowVisible',
	{ args: { focusedArtifactId: Schema.NullOr(Schema.String) } },
	(node: HTMLElement, _args, changes) =>
		changes.pipe(
			Stream.changesWith((left, right) => left.focusedArtifactId === right.focusedArtifactId),
			Stream.runForEach(({ focusedArtifactId }) =>
				Effect.sync(() => {
					if (focusedArtifactId) {
						const focusedRow = node.querySelector(`[data-artifact-id="${focusedArtifactId}"]`)
						if (focusedRow) {
							focusedRow.scrollIntoView({ behavior: 'auto', block: 'nearest' })
						}
					}
				}),
			),
			Effect.as(Component.noop),
		),
)

const truncatedCell = <Msg>(h: Html.H<Msg>, key: string, label: string) =>
	TableCell(h).children(
		h.div.class('max-w-[30vw]').children(
			Tooltip(h, {
				key,
				props: { collisionPadding: 0 },
				view: (tooltip) =>
					TooltipSpanTrigger(
						tooltip,
						h.span.class('block truncate cursor-help font-medium text-terminal-accent'),
					).children(
						label,
						TooltipContent(h, tooltip, { class: 'max-w-[600px]', children: [h.span.children(label)] }),
					),
			}),
		),
	)

// Electric sends JSONB as strings.
const parseFrontmatter = (raw: TableArtifact['frontmatter']): Record<string, unknown> | null => {
	if (typeof raw !== 'string') {
		return raw ?? null
	}
	try {
		return JSON.parse(raw)
	} catch {
		return null
	}
}

const documentTypeOf = (artifact: TableArtifact): DocumentType | null => {
	const frontmatter = parseFrontmatter(artifact.frontmatter)
	if (!frontmatter || typeof frontmatter !== 'object') {
		return null
	}
	const typeValue = frontmatter.type
	if (typeof typeValue !== 'string') {
		return null
	}
	// SAFETY: the includes check proves the string is one of the valid document types.
	return VALID_DOCUMENT_TYPES.includes(typeValue as DocumentType) ? (typeValue as DocumentType) : null
}

const updatedLabel = (value: TableArtifact['last_updated_at']): string => {
	if (typeof value === 'number') {
		return formatTimestamp(new Date(value).toISOString())
	}
	if (typeof value === 'bigint') {
		return formatTimestamp(new Date(Number(value)).toISOString())
	}
	return formatTimestamp(value ?? '')
}

const rowCells = <Msg>(h: Html.H<Msg>, artifact: TableArtifact) => {
	const docType = documentTypeOf(artifact)
	const count = artifact.comment_count
	const updated = artifact.last_updated_at
	return [
		truncatedCell(h, `${artifact.id}:task`, artifact.task_name || artifact.task_slug || '-').key('task'),
		truncatedCell(h, `${artifact.id}:file`, artifact.file_name).key('file'),
		TableCell(h)
			.key('type')
			.children(docType && DocumentTypeBadge(h, { type: docType })),
		TableCell(h)
			.key('comments')
			.children(
				count
					? h.div
							.class('flex items-center gap-1.5 text-muted-foreground')
							.children(
								Icon(h, 'MessageSquare', MessageSquare, { class: 'h-3.5 w-3.5' }),
								h.span.children(String(count)),
							)
					: null,
			),
		TableCell(h)
			.key('updated')
			.children(updated ? h.span.class('text-muted-foreground').children(updatedLabel(updated)) : '-'),
	]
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

// Draw it as `ArtifactTable(h, { props: { artifacts, ... }, onEmit: { EnteredRow: ({ artifact }) => ..., LeftRow: () => ... } })`.
export const ArtifactTable = Html.component({
	name: 'ArtifactTable',
	props: ArtifactTableProps,
	model: Schema.Struct({ sorting: SortSchema }),
	message: ArtifactTableMessage,
	events: ArtifactTableEvents,
}).make({
	init: () => ({ sorting: [{ id: 'last_updated_at', desc: true }] satisfies readonly SortEntry[] }),
	update: {
		ClickedHeader: ($, { columnId, multi }) => {
			const column = columns.find((candidate) => candidate.id === columnId)
			return column
				? $.evolve({ sorting: toggleSorting(column, $.props.artifacts, $.model.sorting, multi) })
				: $.model
		},
		ClickedRow: ($, { artifactId }) => $.run(GoToArtifact.make({ artifactId })),
		EnteredRow: ($, { artifact }) => $.emit(ArtifactTableEvents.EnteredRow({ artifact })),
		LeftRow: ($) => $.emit(ArtifactTableEvents.LeftRow()),
	},
	view: (h, model) => {
		const props: TableProps = h.props
		const { artifacts, focusedArtifactId } = props

		if (props.isLoading) {
			return h.div.class('p-8 text-center text-muted-foreground').children('Loading...')
		}

		if (artifacts.length === 0) {
			return ArtifactsEmptyState(h)
		}

		const rows = sortRows(columns, artifacts, model.sorting)

		return h.div
			.class(cn('overflow-auto', props.className))
			.onMount(KeepFocusedRowVisible({ focusedArtifactId: focusedArtifactId ?? null }))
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
												ArtifactTableMessage.ClickedHeader({
													columnId: id,
													multi: click.shift,
												}),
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
						rows.map((artifact) => {
							const isFocused = focusedArtifactId === artifact.id
							return TableRow(h, {
								class: cn(
									'cursor-pointer transition-colors duration-200 border-l-2! border-b-0',
									isFocused
										? ['border-l-[var(--terminal-accent)]!', 'bg-accent/10']
										: ['border-l-transparent!', 'hover:bg-accent/10'],
									artifact.is_deleted && 'opacity-40',
								),
							})
								.key(artifact.id)
								.attr('data-artifact-id', artifact.id)
								.on('click', ArtifactTableMessage.ClickedRow({ artifactId: artifact.id }))
								.on('mouseenter', ArtifactTableMessage.EnteredRow({ artifact }))
								.on('mouseleave', ArtifactTableMessage.LeftRow())
								.children(rowCells(h, artifact))
						}),
					),
				),
			)
	},
})
