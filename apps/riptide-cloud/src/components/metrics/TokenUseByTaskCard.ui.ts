import type { View } from '@effect/ui'
import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { TokenUseMeasure } from '@humanlayer/riptide-api-contract/api/metrics/tokenUseByTask'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@humanlayer/ui/components/select.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Queue, Schema, Stream } from 'effect'
import { ExternalLink, Search, X } from 'lucide'

import { hrefOf, navigate } from '@/effect-ui/router.ui'
import { memberFor, type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { taskAppUrl } from '@/lib/app-links'

import { formatUsdCompact, formatUsdExact, formatUsdWhole } from './kpis'
import { MetricCardShell } from './MetricCardShell.ui'
import type { MetricsRange } from './range'
import {
	MODE_ORDER,
	modeColorVar,
	modeDisplayName,
	NO_STAGE_KEY,
	STAGE_ORDER,
	stageColorVar,
	stageDisplayName,
} from './stageAttribution'
import {
	AGENT_COLORS,
	AGENT_LABELS,
	AGENT_ORDER,
	barWidthPercent,
	contributorMarkLabel,
	formatShare,
	formatTokens,
	LENS_LABELS,
	lensQuestion,
	MEASURE_LABELS,
	measureValue,
	modelSeriesLookup,
	otherMeasure,
	personSeriesLookup,
	rankModelSeries,
	rankPersonSeries,
	SERIES_COLOR,
	SPLIT_LABELS,
	showsContributorMark,
	splitSegmentsBar,
	supportsSplit,
	taskLabelParts,
	TOKEN_USE_LENSES,
	TOKEN_USE_SPLITS,
	type TokenUseLens,
	type TokenUseSplit,
} from './tokenUse'
import { taskFanOutStream } from './useTaskFanOut.ui'
import { tokenUseByTaskStream } from './useTokenUseByTask.ui'

/**
 * The row grid, shared by the header strip and every task.
 *
 * Rank, name, bar, figures and the link each own a column, so a long task name
 * cannot push a number out of line. Written once because the header and the
 * rows MUST agree — a header whose columns drift from the data underneath is
 * worse than no header.
 */
export const ROW_GRID = 'grid grid-cols-[1.5rem_minmax(0,1fr)_10.5rem_auto_1.125rem] items-center gap-3'
export const FIGURE_GRID = 'grid grid-cols-[4.75rem_4.5rem_4rem] gap-x-3 text-right text-[11px] tabular-nums'

export interface TaskBarSegment {
	key: string
	label: string
	value: number
	color: string
}

export function taskBarSegments(
	split: TokenUseSplit,
	segments: {
		agent: TaskBarSegment[]
		model: TaskBarSegment[]
		stage: TaskBarSegment[]
		person: TaskBarSegment[]
	},
): TaskBarSegment[] {
	if (!splitSegmentsBar(split)) return []
	if (split === 'agent') return segments.agent
	if (split === 'model') return segments.model
	if (split === 'stage') return segments.stage
	return segments.person
}

export function taskListStatus(
	rowCount: number,
	search: string,
	isFetchingNextPage: boolean,
	isFetchNextPageError: boolean,
	hasNextPage: boolean,
): string {
	if (rowCount === 0) return `No task matches “${search}”`
	if (isFetchingNextPage) return 'Loading more…'
	// The loaded rows stay on screen: losing page 6 is no reason to throw away pages 1 to 5.
	if (isFetchNextPageError) return 'Could not load more tasks'
	if (hasNextPage) return 'Scroll for more'
	const taskSuffix = rowCount === 1 ? '' : 's'
	return `End of list · ${rowCount} task${taskSuffix}`
}

type TasksResult = Stream.Success<ReturnType<typeof tokenUseByTaskStream>>
type FanOutResult = Stream.Success<ReturnType<typeof taskFanOutStream>>
type TaskRow = RiptideApiOutputs['metrics']['tokenUseByTask']['data'][number]

export const TokenUseByTaskCardProps = Schema.Struct({
	class: Schema.optional(Schema.String),
	range: opaque<MetricsRange>(),
	lens: opaque<TokenUseLens>(),
	measure: opaque<TokenUseMeasure>(),
	split: opaque<TokenUseSplit>(),
	search: Schema.String,
})

export const TokenUseByTaskCardEvents = UiSchema.TaggedEnum({
	RequestedChangeLens: { lens: opaque<TokenUseLens>() },
	RequestedChangeMeasure: { measure: opaque<TokenUseMeasure>() },
	RequestedChangeSplit: { split: opaque<TokenUseSplit>() },
	RequestedChangeSearch: { search: Schema.String },
})

const Message = UiSchema.TaggedEnum({
	ChangedTasks: { result: opaque<TasksResult>() },
	ChangedFanOut: { result: opaque<FanOutResult>() },
	ChangedMembers: { members: opaque<OrgMembersState>() },
	PickedLens: { lens: opaque<TokenUseLens>() },
	PickedMeasure: { measure: opaque<TokenUseMeasure>() },
	PickedSplit: { value: Schema.String },
	ChangedSearch: { search: Schema.String },
	ReachedListEnd: {},
	ClickedRetry: {},
	ClickedTaskLink: { taskId: Schema.String },
})

type CardMessage = Schema.Schema.Type<typeof Message>

// React Query owns the paging; this only asks for the next page.
const FetchNextPage = Command.make(
	'cloud/metrics/TokenUseFetchNextPage',
	{ args: { result: opaque<TasksResult>() } },
	({ result }) => Effect.promise(() => result.fetchNextPage()).pipe(Effect.as(Component.noop)),
)

// The task page inside the app (the fallback of TaskLink when riptide-ui's origin was not built in).
const OpenTaskArtifacts = Command.make(
	'cloud/metrics/TokenUseOpenTaskArtifacts',
	{ args: { taskId: Schema.String } },
	({ taskId }) => navigate({ to: '/tasks/$taskId/artifacts', params: { taskId } }).pipe(Effect.as(Component.noop)),
)

// Reports when the sentinel after the last row is on screen. Not scroll arithmetic, which cannot fire when there is
// nothing to scroll: a sentinel already on screen fires on its own, so the list keeps pulling until the box is full.
const ObserveListEnd = Mount.makeStream('cloud/metrics/ObserveTokenUseListEnd', {}, (sentinel: HTMLElement) =>
	Stream.callback<true>(
		Effect.fnUntraced(function* (queue) {
			yield* Effect.acquireRelease(
				Effect.sync(() => {
					const observer = new IntersectionObserver(
						(entries) => {
							if (entries.some((entry) => entry.isIntersecting)) {
								Queue.offerUnsafe(queue, true)
							}
						},
						// The scroll box is the sentinel's parent; a row-height of slack so the fetch is in flight before the end.
						{ root: sentinel.parentElement, rootMargin: '96px' },
					)
					observer.observe(sentinel)
					return observer
				}),
				(observer) => Effect.sync(() => observer.disconnect()),
			)
		}),
	),
)

// A plain left click follows the link in the app; anything else is the browser's.
const isPlainLeftClick = (click: {
	readonly button: number
	readonly ctrl: boolean
	readonly meta: boolean
	readonly shift: boolean
	readonly alt: boolean
}) => click.button === 0 && !click.ctrl && !click.meta && !click.shift && !click.alt

/* ─────────────────────────── shared pieces ─────────────────────────── */

const Segmented = <Msg, T extends string>(
	h: Html.H<Msg>,
	input: {
		readonly label: string
		readonly options: ReadonlyArray<{ readonly value: T; readonly label: string }>
		readonly value: T
		readonly disabled?: boolean | undefined
		readonly onChange: (next: T) => Msg
	},
) =>
	h.div
		.class('flex overflow-hidden rounded-md border')
		.attrs({ role: 'group', 'aria-label': input.label })
		.children(
			...input.options.map((option, index) =>
				Button(h, {
					type: 'button',
					variant: 'ghost',
					size: 'sm',
					class: cn(
						'h-7 rounded-none px-3 text-[10px] font-medium tracking-wider uppercase',
						index > 0 && 'border-l',
						input.value === option.value && 'bg-primary text-primary-foreground hover:bg-primary',
					),
				})
					.key(option.value)
					.disabled(input.disabled ?? false)
					.attr('aria-pressed', String(input.value === option.value))
					.on('click', () => input.onChange(option.value))
					.children(option.label),
			),
		)

// A link to a task's page: an external anchor to the app origin when it was built in, otherwise the in-app artifacts route.
const TaskLink = <Msg, C extends View.Children<Msg>>(
	h: Html.H<Msg>,
	input: {
		readonly taskId: string
		readonly class?: string | undefined
		readonly title?: string | undefined
		readonly ariaLabel?: string | undefined
		readonly onNavigate: (taskId: string) => Msg
		readonly children: C
	},
) => {
	const href = taskAppUrl(input.taskId)
	const anchor = h.a
		.attr('href', href ?? hrefOf({ to: '/tasks/$taskId/artifacts', params: { taskId: input.taskId } }))
		.attr('class', input.class)
		.attr('title', input.title)
		.attr('aria-label', input.ariaLabel)
	return (
		href
			? anchor
			: anchor.on('click', (click) => (isPlainLeftClick(click) ? input.onNavigate(input.taskId) : undefined), {
					preventDefault: true,
				})
	).children(input.children)
}

const BlockLabel = <Msg>(h: Html.H<Msg>, input: { readonly children: string }) =>
	h.p.class('text-muted-foreground mb-2 text-[10px] tracking-widest uppercase').children(input.children)

const legendSwatch = <Msg>(h: Html.H<Msg>, color: string) =>
	h.i.class('inline-block size-2 shrink-0 rounded-[2px]').style({ background: color }).attr('aria-hidden', 'true')

/* ───────────────────────────── tasks lens ───────────────────────────── */

interface LegendEntry {
	readonly key: string
	readonly label: string
	readonly color: string
}

// Filtered to what is on screen, per split. The filters test the MEASURE, not mere presence, because the segment builder
// drops any band worth zero.
const legendEntriesOf = (
	split: TokenUseSplit,
	rows: ReadonlyArray<TaskRow>,
	shown: TokenUseMeasure,
	models: ReadonlyArray<LegendEntry>,
	people: ReadonlyArray<LegendEntry>,
): ReadonlyArray<LegendEntry> => {
	switch (split) {
		case 'agent':
			return AGENT_ORDER.filter((agent) =>
				rows.some((row) => row.agents.some((entry) => entry.agent === agent && measureValue(entry, shown) > 0)),
			).map((agent) => ({ key: agent, label: AGENT_LABELS[agent], color: AGENT_COLORS[agent] }))
		case 'stage':
			return STAGE_ORDER.concat(NO_STAGE_KEY)
				.filter((stage) =>
					rows.some((row) =>
						row.stages.some((entry) => entry.stage === stage && measureValue(entry, shown) > 0),
					),
				)
				.map((stage) => ({ key: stage, label: stageDisplayName(stage), color: stageColorVar(stage) }))
		case 'mode':
			return MODE_ORDER.filter((mode) => rows.some((row) => row.mode === mode)).map((mode) => ({
				key: mode,
				label: modeDisplayName(mode),
				color: modeColorVar(mode),
			}))
		case 'person':
			return people
		case 'model':
			return models
		default:
			return []
	}
}

// Accumulates a row's folded series into the ranked series' bands, in the ranked (fixed) colour order.
const foldedSegments = (
	ranked: ReadonlyArray<LegendEntry>,
	totals: ReadonlyMap<string, { value: number; color: string }>,
): TaskBarSegment[] =>
	ranked.flatMap((entry) => {
		const total = totals.get(entry.key)
		return total ? [{ key: entry.key, label: entry.label, value: total.value, color: total.color }] : []
	})

const addTotal = (
	totals: Map<string, { value: number; color: string }>,
	found: { readonly key: string; readonly color: string },
	value: number,
) => {
	const current = totals.get(found.key)
	totals.set(found.key, { value: (current?.value ?? 0) + value, color: found.color })
}

const taskTitle = (row: TaskRow, matchedTokens: number, ticket: string | null, name: string) =>
	[
		ticket ? `${ticket} — ${name}` : name,
		`${formatTokens(row.tokens)} tokens · ${formatUsdExact(row.costUsd)} · ${row.sessionCount} sessions`,
		`${formatShare(row.tokens, matchedTokens)} of the matching tasks’ tokens`,
		`${row.contributorCount} contributor${row.contributorCount === 1 ? '' : 's'} · ${row.modelCount} model${row.modelCount === 1 ? '' : 's'}`,
		`mode: ${modeDisplayName(row.mode)}`,
	].join('\n')

const bandTooltip = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly taskId: string
		readonly segment: TaskBarSegment
		readonly value: number
		readonly formatExact: (value: number) => string
	},
) => {
	const { segment, value, formatExact } = input
	return Tooltip(h, {
		key: `${input.taskId}:${segment.key}`,
		props: { side: 'top' },
		view: (tooltip) =>
			TooltipSpanTrigger(
				tooltip,
				h.span
					.attrs({
						tabindex: '0',
						'aria-label': `${segment.label}, ${formatExact(segment.value)}, ${formatShare(segment.value, value)} of this task`,
					})
					.class(
						'focus-visible:ring-ring block h-full min-w-px first:rounded-l-[2px] last:rounded-r-[2px] focus-visible:ring-1 focus-visible:ring-inset focus-visible:outline-none',
					)
					.style({ width: `${(segment.value / value) * 100}%`, background: segment.color }),
			).children(
				TooltipContent(h, tooltip, {
					class: 'border-border/50 bg-background text-foreground border shadow-xl',
					arrowClass: 'bg-background fill-background',
					children: [
						h.div
							.class('grid gap-1')
							.children(
								h.div
									.class('flex items-center gap-1.5 font-medium')
									.children(legendSwatch(h, segment.color), segment.label),
								h.div
									.class('text-muted-foreground tabular-nums')
									.children(
										`${formatExact(segment.value)} · ${formatShare(segment.value, value)} of this task`,
									),
							),
					],
				}),
			),
	})
}

const TasksLens = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly result: TasksResult | null
		readonly members: OrgMembersState | null
		readonly measure: TokenUseMeasure
		readonly split: TokenUseSplit
		readonly search: string
		readonly onMeasure: (measure: TokenUseMeasure) => Msg
		readonly onSearch: (search: string) => Msg
		readonly onRetry: Msg
		readonly onListEnd: Msg
		readonly onTaskLink: (taskId: string) => Msg
	},
) => {
	const { result, measure, split, search } = input
	const data = result?.data
	const hasNextPage = result?.hasNextPage ?? false
	const isFetchingNextPage = result?.isFetchingNextPage ?? false
	const isFetchNextPageError = result?.isFetchNextPageError ?? false

	// Every page carries the same matched-set totals; page one is the one that always exists once anything has loaded.
	const first = data?.pages[0]
	const rows = data?.pages.flatMap((page) => page.data) ?? []
	const matched = first?.matched
	// THE bar scale, from the server and not from the loaded rows.
	const max = first?.maxValue ?? 0
	// What the rows ON SCREEN are ranked by: the previous page stays up while a flipped measure loads.
	const shown = first?.measure ?? measure
	const format = shown === 'cost' ? formatUsdWhole : formatTokens
	// Tooltips about a BAND get exact dollars: a band is a fraction of the task total.
	const formatExact = shown === 'cost' ? formatUsdExact : formatTokens

	// Ranked once for the whole list, not per row, so every bar paints the same model the same colour.
	const models = rankModelSeries(rows)
	const modelSeries = modelSeriesLookup(models)

	// A row that resolves late falls back to the raw id in the meantime.
	const members = input.members
	const people = rankPersonSeries(rows, (userId) => (members ? memberFor(members, userId)?.displayName : undefined))
	const personSeries = personSeriesLookup(people)

	const legendEntries = legendEntriesOf(split, rows, shown, models, people)
	const secondary = otherMeasure(measure)

	const segmentsOf = (row: TaskRow) => {
		// Both splits paint in a FIXED order, never in each row's own rank order.
		const agentSegments = AGENT_ORDER.flatMap((agent) => {
			const entry = row.agents.find((candidate) => candidate.agent === agent)
			const segmentValue = entry ? measureValue(entry, shown) : 0
			return segmentValue > 0
				? [{ key: agent, label: AGENT_LABELS[agent], value: segmentValue, color: AGENT_COLORS[agent] }]
				: []
		})
		// Models fold past the cap, so several of a row's models can land in the same band.
		const modelTotals = new Map<string, { value: number; color: string }>()
		for (const entry of row.models) {
			const found = modelSeries(entry.model)
			if (!found) {
				continue
			}
			const segmentValue = measureValue(entry, shown)
			if (segmentValue > 0) {
				addTotal(modelTotals, found, segmentValue)
			}
		}
		const stageSegments = STAGE_ORDER.concat(NO_STAGE_KEY).flatMap((stage) => {
			const entry = row.stages.find((candidate) => candidate.stage === stage)
			const segmentValue = entry ? measureValue(entry, shown) : 0
			return segmentValue > 0
				? [{ key: stage, label: stageDisplayName(stage), value: segmentValue, color: stageColorVar(stage) }]
				: []
		})
		// People fold past the cap exactly like models.
		const personTotals = new Map<string, { value: number; color: string }>()
		for (const entry of row.contributors) {
			const found = personSeries(entry.userId)
			if (!found) {
				continue
			}
			const segmentValue = measureValue(entry, shown)
			if (segmentValue > 0) {
				addTotal(personTotals, found, segmentValue)
			}
		}
		return taskBarSegments(split, {
			agent: agentSegments,
			model: foldedSegments(models, modelTotals),
			stage: stageSegments,
			person: foldedSegments(people, personTotals),
		})
	}

	const taskRow = (row: TaskRow, index: number) => {
		const value = measureValue(row, shown)
		const { ticket, name } = taskLabelParts(row.name, row.ticketId)
		const segments = segmentsOf(row)
		// `mode` recolours the whole bar: the task has a single workflow_type.
		const barColor = split === 'mode' ? modeColorVar(row.mode) : SERIES_COLOR

		const bands =
			segments.length > 0
				? segments.map((segment) => bandTooltip(h, { taskId: row.taskId, segment, value, formatExact }))
				: [h.div.class('h-full w-full rounded-r-[2px]').style({ background: barColor })]

		return h.li
			.key(row.taskId)
			.class(cn(ROW_GRID, 'hover:bg-muted/60 group rounded-sm px-1 py-[3px]'))
			.attr('title', taskTitle(row, matched?.tokens ?? 0, ticket, name))
			.children(
				h.span.class('text-muted-foreground/70 text-[10.5px] tabular-nums').children(String(index + 1)),
				h.div.class('flex min-w-0 items-baseline gap-2').children(
					TaskLink(h, {
						taskId: row.taskId,
						class: 'hover:text-primary focus-visible:text-primary decoration-muted-foreground/40 truncate text-xs underline decoration-dotted underline-offset-[3px] hover:decoration-current hover:decoration-solid',
						onNavigate: input.onTaskLink,
						children: [ticket ? h.span.class('text-primary').children(ticket, ' ') : undefined, name],
					}),
					showsContributorMark(row.contributorCount)
						? h.span
								.class('text-primary shrink-0 text-[10px]')
								.children(contributorMarkLabel(row.contributorCount))
						: undefined,
				),
				h.div
					.class('flex h-2 gap-0.5')
					.style({ width: `${barWidthPercent(value, max)}%` })
					.children(...bands),
				h.div
					.class(cn(FIGURE_GRID, 'text-foreground items-baseline'))
					.children(
						h.span.children(format(value)),
						h.span.children(shown === 'cost' ? formatTokens(row.tokens) : formatUsdWhole(row.costUsd)),
						h.span.children(`${row.sessionCount} sess`),
					),
				TaskLink(h, {
					taskId: row.taskId,
					ariaLabel: `Open ${name}`,
					title: `Open ${name}`,
					class: 'text-muted-foreground/40 hover:text-primary group-hover:text-muted-foreground focus-visible:text-primary flex size-[18px] items-center justify-center transition-colors',
					onNavigate: input.onTaskLink,
					children: [Icon(h, 'ExternalLink', ExternalLink, { class: 'size-3' })],
				}),
			)
	}

	return h.div.class('flex flex-col').children(
		h.div.class('mb-2.5 flex justify-end').children(
			h.div.class('relative').children(
				Icon(h, 'Search', Search, {
					class: 'text-muted-foreground pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2',
				}),
				Input(h, { class: 'h-7 w-56 pr-7 pl-7 text-xs' })
					.key('filter')
					.value(search)
					.attrs({ placeholder: 'Filter by task', 'aria-label': 'Filter tasks' })
					.on('input', ({ value }) => input.onSearch(value)),
				search
					? Button(h, {
							type: 'button',
							variant: 'ghost',
							size: 'sm',
							class: 'absolute top-1/2 right-0 h-7 w-7 -translate-y-1/2 p-0',
						})
							.key('clear')
							.attr('aria-label', 'Clear filter')
							.on('click', () => input.onSearch(''))
							.children(Icon(h, 'X', X, { class: 'size-3' }))
					: undefined,
			),
		),
		h.div.class('max-h-[22rem] overflow-y-auto overscroll-contain pr-1.5').children(
			h.div
				.class(
					cn(
						ROW_GRID,
						'bg-card sticky top-0 z-10 items-end border-b px-1 pb-1.5',
						'text-muted-foreground text-[9.5px] tracking-wider uppercase',
					),
				)
				.children(
					h.span.children('#'),
					h.span.children('Task'),
					h.span.children(h.span.class('sr-only').children(MEASURE_LABELS[shown])),
					h.span.class(cn(FIGURE_GRID, 'text-[9.5px] tracking-wider')).children(
						h.button
							.attrs({ type: 'button', 'aria-pressed': 'true' })
							.class('text-primary text-right tracking-wider uppercase')
							.on('click', () => input.onMeasure(measure))
							.children(`${MEASURE_LABELS[measure]} ▾`),
						h.button
							.attrs({ type: 'button', 'aria-pressed': 'false' })
							.class('hover:text-foreground text-right tracking-wider uppercase')
							.on('click', () => input.onMeasure(secondary))
							.children(MEASURE_LABELS[secondary]),
						h.span.children('Sess'),
					),
					h.span.class('sr-only').children('Open'),
				),
			h.ul.class('mt-1.5 flex list-none flex-col gap-0 p-0').children(...rows.map(taskRow)),
			// Mounted only while there is a page to fetch and none in flight, and not after a failure: a failing page
			// would otherwise remount the sentinel and hammer the API in a loop.
			hasNextPage && !isFetchingNextPage && !isFetchNextPageError
				? h.div
						.key('sentinel')
						.attr('aria-hidden', 'true')
						.onMount(ObserveListEnd().pipe(Mount.map(() => input.onListEnd)))
				: undefined,
			h.p
				.class('text-muted-foreground py-3 text-center text-[10px] tracking-wider uppercase')
				.children(taskListStatus(rows.length, search, isFetchingNextPage, isFetchNextPageError, hasNextPage)),
			isFetchNextPageError
				? h.div.class('flex justify-center pb-3').children(
						Button(h, { type: 'button', variant: 'ghost', size: 'sm', class: 'h-6 text-[10px]' })
							.on('click', () => input.onRetry)
							.children('Retry'),
					)
				: undefined,
		),
		split !== 'none' && rows.length > 0
			? h.div
					.class('text-muted-foreground mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[10px]')
					.children(
						...legendEntries.map((entry) =>
							h.span
								.key(entry.key)
								.class('inline-flex items-center gap-1.5')
								.children(legendSwatch(h, entry.color), entry.label),
						),
					)
			: undefined,
		h.div
			.class('text-muted-foreground mt-3 flex justify-between border-t pt-2.5 text-[10.5px] tabular-nums')
			.children(
				h.span.children(
					`Showing ${rows.length} of ${matched?.taskCount ?? 0} ${search ? 'matching ' : ''}task${(matched?.taskCount ?? 0) === 1 ? '' : 's'} · ${formatTokens(matched?.tokens ?? 0)} · ${formatUsdCompact(matched?.costUsd ?? 0)}`,
				),
				h.span.children(`Sorted by ${shown === 'cost' ? 'cost' : 'tokens'}, highest first`),
			),
	)
}

/* ──────────────────────────── fan-out lens ──────────────────────────── */

const FanOutLens = <Msg>(h: Html.H<Msg>, input: { readonly data: FanOutResult['data'] }) => {
	const { data } = input

	const blocks = [
		{
			title: 'Contributors per task',
			buckets: data?.contributors ?? [],
			unit: (count: number, folded: boolean) =>
				`${count}${folded ? '+' : ''} ${count === 1 && !folded ? 'person' : 'people'}`,
		},
		{
			title: 'Coding agents per task',
			buckets: data?.agents ?? [],
			unit: (count: number, folded: boolean) =>
				`${count}${folded ? '+' : ''} agent${count === 1 && !folded ? '' : 's'}`,
		},
		{
			title: 'Models per task',
			buckets: data?.models ?? [],
			unit: (count: number, folded: boolean) =>
				folded ? `${count} or more` : `${count} model${count === 1 ? '' : 's'}`,
		},
	]

	const totalTasks = data?.taskCount ?? 0
	const totalTokens = data?.tokens ?? 0

	return h.div.class('flex flex-col').children(
		h.div.class('grid gap-6 sm:grid-cols-2 lg:grid-cols-3').children(
			...blocks.map((block) =>
				h.div.key(block.title).children(
					BlockLabel(h, { children: block.title }),
					...block.buckets.map((bucket) => {
						const taskShare = totalTasks > 0 ? (bucket.taskCount / totalTasks) * 100 : 0
						const tokenShare = totalTokens > 0 ? (bucket.tokens / totalTokens) * 100 : 0
						return h.div
							.key(`${bucket.count}-${bucket.folded}`)
							.class('mb-2 grid grid-cols-[76px_minmax(0,1fr)] items-center gap-2.5')
							.attr(
								'title',
								`${block.unit(bucket.count, bucket.folded)}\n${bucket.taskCount} of ${totalTasks} tasks (${formatShare(bucket.taskCount, totalTasks)})\n${formatTokens(bucket.tokens)} tokens (${formatShare(bucket.tokens, totalTokens)}) · ${formatUsdExact(bucket.costUsd)}`,
							)
							.children(
								h.span.class('text-xs').children(block.unit(bucket.count, bucket.folded)),
								h.div.children(
									h.div.class('flex flex-col gap-0.5').children(
										h.div
											.class('bg-muted-foreground/35 h-1.5 rounded-r-[2px]')
											.style({ width: `${Math.max(taskShare, 0.6)}%` }),
										h.div.class('h-1.5 rounded-r-[2px]').style({
											width: `${Math.max(tokenShare, 0.6)}%`,
											background: SERIES_COLOR,
										}),
									),
									h.div
										.class('text-muted-foreground mt-0.5 text-[10px] tabular-nums')
										.children(
											`${bucket.taskCount} tasks · ${formatShare(bucket.tokens, totalTokens)} of tokens`,
										),
								),
							)
					}),
				),
			),
		),
		h.div
			.class('text-muted-foreground mt-3 flex flex-wrap gap-3 border-t pt-3 text-[10.5px]')
			.children(
				h.span
					.class('inline-flex items-center gap-1.5')
					.children(
						h.i
							.class('bg-muted-foreground/35 inline-block size-2 rounded-[2px]')
							.attr('aria-hidden', 'true'),
						'Share of tasks',
					),
				h.span
					.class('inline-flex items-center gap-1.5')
					.children(
						h.i
							.class('inline-block size-2 rounded-[2px]')
							.style({ background: SERIES_COLOR })
							.attr('aria-hidden', 'true'),
						'Share of tokens',
					),
			),
	)
}

/* ────────────────────────────── the card ────────────────────────────── */

// Token use by task: one instrument, two lenses, the page's one range. The lens, measure, split and filter live in the
// URL, so the card reports a change as an event and reads the new value back as a prop. Only the shown lens queries.
// `TokenUseByTaskCard(h, { props: { range, lens, measure, split, search, class? }, onEmit: { RequestedChangeLens: ({ lens }) => msg, RequestedChangeMeasure, RequestedChangeSplit, RequestedChangeSearch } })`.
export const TokenUseByTaskCard = Html.component({
	name: 'TokenUseByTaskCard',
	props: TokenUseByTaskCardProps,
	model: Schema.Struct({
		tasks: Schema.NullOr(opaque<TasksResult>()),
		fanOut: Schema.NullOr(opaque<FanOutResult>()),
		members: Schema.NullOr(opaque<OrgMembersState>()),
	}),
	message: Message,
	events: TokenUseByTaskCardEvents,
}).make({
	init: () => ({ tasks: null, fanOut: null, members: null }),
	update: {
		ChangedTasks: ($, { result }) => $.evolve({ tasks: result }),
		ChangedFanOut: ($, { result }) => $.evolve({ fanOut: result }),
		ChangedMembers: ($, { members }) => $.evolve({ members }),
		PickedLens: ($, { lens }) => $.emit(TokenUseByTaskCardEvents.RequestedChangeLens({ lens })),
		PickedMeasure: ($, { measure }) => $.emit(TokenUseByTaskCardEvents.RequestedChangeMeasure({ measure })),
		PickedSplit: ($, { value }) => {
			const split = TOKEN_USE_SPLITS.find((option) => option === value)
			return split === undefined ? $.model : $.emit(TokenUseByTaskCardEvents.RequestedChangeSplit({ split }))
		},
		ChangedSearch: ($, { search }) => $.emit(TokenUseByTaskCardEvents.RequestedChangeSearch({ search })),
		ReachedListEnd: ($) => ($.model.tasks ? $.run(FetchNextPage.make({ result: $.model.tasks })) : $.model),
		ClickedRetry: ($) => ($.model.tasks ? $.run(FetchNextPage.make({ result: $.model.tasks })) : $.model),
		ClickedTaskLink: ($, { taskId }) => $.run(OpenTaskArtifacts.make({ taskId })),
	},
	subscriptions: ({ props }) => {
		const { range, measure, search, lens } = props
		// Only the shown lens queries: the hidden one must not load a result nothing renders.
		return [
			lens === 'tasks' &&
				Subscription.make(
					'cloud/metrics/TokenUseTasks',
					[range.from, range.to, range.bucket, measure, search.trim()],
					() =>
						tokenUseByTaskStream(range, measure, search).pipe(
							Stream.map((result) => Message.ChangedTasks({ result })),
						),
				),
			lens === 'tasks' &&
				Subscription.make(
					'cloud/metrics/TokenUseOrgMembers',
					orgMembersStream().pipe(Stream.map((members) => Message.ChangedMembers({ members }))),
				),
			lens === 'fanout' &&
				Subscription.make('cloud/metrics/TokenUseFanOut', [range.from, range.to, range.bucket], () =>
					taskFanOutStream(range).pipe(Stream.map((result) => Message.ChangedFanOut({ result }))),
				),
		]
	},
	view: (h, model) => {
		const { lens, measure, split, search } = h.props
		const active = lens === 'tasks' ? model.tasks : model.fanOut
		const first = model.tasks?.data?.pages[0]
		const startDate = lens === 'tasks' ? first?.startDate : model.fanOut?.data?.startDate
		const endDate = lens === 'tasks' ? first?.endDate : model.fanOut?.data?.endDate
		const isLoading = active === null || active.isLoading

		// A filter that matches nothing is NOT an empty card: the list renders its own "no task matches" line.
		const isEmpty =
			lens === 'tasks'
				? search.trim().length === 0 && (first?.matched.taskCount ?? 0) === 0
				: (model.fanOut?.data?.taskCount ?? 0) === 0

		return MetricCardShell<CardMessage>(h, {
			class: h.props.class,
			title: 'Token use by task',
			question: lensQuestion(lens, measure),
			startDate,
			endDate,
			sentryComponent: 'TokenUseByTaskCard',
			// The shell replaces the WHOLE card with "Unable to load" when this is set, so it only gets an error while there
			// is nothing else to show: a failing later page must not discard the pages already on screen.
			error: lens === 'tasks' && (model.tasks?.data?.pages.length ?? 0) > 0 ? undefined : active?.error,
			isLoading,
			isEmpty: !isLoading && isEmpty,
			infoNotes: [
				'Tokens are input + output + cache read + cache creation, summed over every session on the task. Sub-agent tokens count toward the parent session’s task.',
				'Tokens are NOT comparable across coding agents — they bill at very different rates per token, so the tokens and cost rankings are different orderings of the range, not one list re-sorted. Clicking a figure column re-ranks server-side.',
				'The list covers every task in the range and pages in as you scroll. The filter matches task names and ticket ids server-side, so it searches the whole range and not just the rows already loaded.',
				'Contributors are shown as a COUNT and only when a task had more than one. No name or per-person total is shown, and the query returns no user identifier.',
				'Usage collection began in July 2026; earlier ranges read as empty, not as zero use.',
			],
			headerAction: Select(h, {
				props: {
					items: TOKEN_USE_SPLITS.map((option) => ({ value: option, label: SPLIT_LABELS[option] })),
					value: split,
					disabled: !supportsSplit(lens),
					align: 'end',
				},
				onEmit: {
					RequestedOpen: () => undefined,
					RequestedClose: () => undefined,
					Picked: ({ value }) => Message.PickedSplit({ value }),
				},
				view: (select) =>
					h.div.class('flex flex-wrap items-center gap-2').children(
						Segmented(h, {
							label: 'Lens',
							value: lens,
							onChange: (next) => Message.PickedLens({ lens: next }),
							options: TOKEN_USE_LENSES.map((value) => ({ value, label: LENS_LABELS[value] })),
						}),
						SelectContent(h, select, {
							children: TOKEN_USE_SPLITS.map((option) =>
								SelectItem(h, select, {
									value: option,
									class: 'text-xs',
									children: [SPLIT_LABELS[option]],
								}),
							),
						}),
						SelectTrigger(h, select, {
							size: 'sm',
							class: 'h-7 gap-1.5 px-2.5 text-[10px] font-medium tracking-wider uppercase',
							children: [SelectValue(h, select)],
						}).attr('aria-label', 'Split'),
					),
			}),
			children:
				lens === 'tasks'
					? TasksLens<CardMessage>(h, {
							result: model.tasks,
							members: model.members,
							measure,
							split,
							search,
							onMeasure: (next) => Message.PickedMeasure({ measure: next }),
							onSearch: (next) => Message.ChangedSearch({ search: next }),
							onRetry: Message.ClickedRetry(),
							onListEnd: Message.ReachedListEnd(),
							onTaskLink: (taskId) => Message.ClickedTaskLink({ taskId }),
						})
					: FanOutLens<CardMessage>(h, { data: model.fanOut?.data }),
		})
	},
})
