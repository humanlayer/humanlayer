import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { HostProcessGroup } from '@humanlayer/db/tables/online-hosts'
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleRoot,
	CollapsibleTrigger,
} from '@humanlayer/ui/components/collapsible.ui'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@humanlayer/ui/components/table.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema } from 'effect'
import { ArrowDown, ChevronRight } from 'lucide'

import {
	cpuLevel,
	formatMemory,
	formatProcessGroupName,
	formatProcessShare,
	type PressureLevel,
	type ProcessGroupSort,
	sortProcessGroups,
} from '@/lib/host-stats'

const LEVEL_TEXT: Record<PressureLevel, string> = {
	ok: 'text-foreground',
	warn: 'text-[var(--terminal-warning)]',
	crit: 'text-[var(--terminal-error)]',
}

const LEVEL_FILL: Record<PressureLevel, string> = {
	ok: 'bg-[var(--terminal-success)]',
	warn: 'bg-[var(--terminal-warning)]',
	crit: 'bg-[var(--terminal-error)]',
}

const HEAD_CLASS = 'h-7 px-2 font-mono text-[10px] font-normal uppercase tracking-wider text-muted-foreground'
const NUMERIC_HEAD_CLASS = cn(HEAD_CLASS, 'text-right')
const CELL_CLASS = 'px-2 py-1 font-mono text-[11px] tabular-nums'

const SortSchema = Schema.Literals(['cpu', 'memory'])

export const HostTopProcessesProps = Schema.Struct({
	groups: opaque<readonly HostProcessGroup[]>(),
	memTotalBytes: Schema.Number,
})

const HostTopProcessesMessage = UiSchema.TaggedEnum({
	ClickedSortHead: { sort: SortSchema },
})

const SortableHead = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly label: string
		readonly sort: ProcessGroupSort
		readonly activeSort: ProcessGroupSort
		readonly onSort: (sort: ProcessGroupSort) => Msg
	},
) => {
	const active = input.sort === input.activeSort
	return TableHead(h, { class: NUMERIC_HEAD_CLASS })
		.attr('aria-sort', active ? 'descending' : 'none')
		.children(
			h.button
				.attr('type', 'button')
				.class(cn('inline-flex items-center gap-1 uppercase tracking-wider', active && 'text-foreground'))
				.on('click', () => input.onSort(input.sort))
				.children(
					input.label,
					Icon(h, 'ArrowDown', ArrowDown, { class: cn('size-3', !active && 'invisible') }),
				),
		)
}

const CpuCell = <Msg>(h: Html.H<Msg>, input: { readonly cpuPct: number }) => {
	const level = cpuLevel(input.cpuPct)
	return h.span
		.class('flex items-center justify-end gap-2')
		.children(
			h.span
				.class('relative block h-1 w-12 bg-foreground/10')
				.children(
					h.span
						.class(cn('absolute inset-y-0 left-0 block', LEVEL_FILL[level]))
						.style({ width: `${Math.min(100, input.cpuPct)}%` }),
				),
			h.span.class(cn('w-12 text-right', LEVEL_TEXT[level])).children(formatProcessShare(input.cpuPct)),
		)
}

// `HostTopProcesses(h, { props: { groups, memTotalBytes } })`: a collapsed "Top processes" section; the sort column is its own state.
export const HostTopProcesses = Html.component({
	name: 'HostTopProcesses',
	props: HostTopProcessesProps,
	model: Schema.Struct({ sort: SortSchema }),
	message: HostTopProcessesMessage,
}).make({
	init: () => ({ sort: 'cpu' }),
	update: {
		ClickedSortHead: ($, { sort }) => $.evolve({ sort }),
	},
	view: (h, model) => {
		const { groups, memTotalBytes } = h.props
		// A view returns one node: an empty text node where React rendered null.
		if (groups.length === 0) {
			return h.text('')
		}
		const busiest = sortProcessGroups(groups, 'cpu')[0]

		return Collapsible(h, {
			props: { defaultOpen: false },
			onEmit: { Toggled: () => undefined },
			view: (collapsible) =>
				CollapsibleRoot(collapsible, h.div.class('mt-3')).children(
					CollapsibleTrigger(
						collapsible,
						h.button
							.attr('type', 'button')
							.class(
								'group/processes flex items-center gap-1 font-mono text-[10px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring',
							),
					).children(
						Icon(h, 'ChevronRight', ChevronRight, {
							class: 'size-3 transition-transform group-data-[state=open]/processes:rotate-90',
						}),
						h.span.class('uppercase tracking-wider').children('Top processes'),
						busiest &&
							h.span
								.class('ml-2')
								.children(
									formatProcessGroupName(busiest),
									' busiest at ',
									formatProcessShare(busiest.cpuPct),
									' CPU',
								),
					),
					CollapsibleContent(collapsible, h.div)?.children(
						Table(h, { class: 'mt-1' }).children(
							TableHeader(h).children(
								TableRow(h).children(
									TableHead(h, { class: HEAD_CLASS }).children('Process'),
									TableHead(h, { class: NUMERIC_HEAD_CLASS }).children('Count'),
									SortableHead(h, {
										label: 'CPU',
										sort: 'cpu',
										activeSort: model.sort,
										onSort: (sort) => HostTopProcessesMessage.ClickedSortHead({ sort }),
									}),
									SortableHead(h, {
										label: 'Memory',
										sort: 'memory',
										activeSort: model.sort,
										onSort: (sort) => HostTopProcessesMessage.ClickedSortHead({ sort }),
									}),
									TableHead(h, { class: NUMERIC_HEAD_CLASS }).children('Share of RAM'),
								),
							),
							TableBody(h).children(
								sortProcessGroups(groups, model.sort).map((group) =>
									TableRow(h)
										.key(`${group.startedByDaemon ? 'daemon' : 'other'}:${group.name}`)
										.children(
											TableCell(h, { class: cn(CELL_CLASS, 'max-w-0 truncate') }).children(
												group.name,
												group.startedByDaemon &&
													h.span
														.class('ml-2 text-[10px] text-[var(--terminal-accent)]')
														.children('HumanLayer'),
											),
											TableCell(h, {
												class: cn(CELL_CLASS, 'w-16 text-right text-muted-foreground'),
											}).children(String(group.processCount)),
											TableCell(h, { class: cn(CELL_CLASS, 'w-32') }).children(
												CpuCell(h, { cpuPct: group.cpuPct }),
											),
											TableCell(h, { class: cn(CELL_CLASS, 'w-20 text-right') }).children(
												formatMemory(group.memBytes),
											),
											TableCell(h, {
												class: cn(CELL_CLASS, 'w-24 text-right text-muted-foreground'),
											}).children(
												formatProcessShare(
													memTotalBytes > 0 ? (group.memBytes / memTotalBytes) * 100 : 0,
												),
											),
										),
								),
							),
						),
						h.p
							.class('mt-1 px-2 font-mono text-[10px] text-muted-foreground')
							.children(
								'CPU is the share of the whole host since the previous sample. Processes that start and exit between samples are not counted.',
							),
					),
				),
		})
	},
})
