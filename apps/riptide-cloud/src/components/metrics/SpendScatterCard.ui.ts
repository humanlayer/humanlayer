import { Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import type { CodingAgent } from '@humanlayer/schemas/coding-agent'
import type { ScatterDataPoint } from '@humanlayer/ui/components/charts/scatter-chart.ui'
import { ScatterChart, type ScatterTooltipExtra } from '@humanlayer/ui/components/charts/scatter-chart.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Schema, Stream } from 'effect'

import { memberFor, type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'

import { elapsedWeeksInRange } from './clientBuckets'
import { FilterDropdowns } from './FilterDropdown.ui'
import { filterAsymmetryNote, filterSummary, type ScatterFilters } from './filters'
import { costPerKlocLabel, formatCompact, formatUsdCompact, locRatioBlockingFilter } from './kpis'
import {
	LENS_DEFINITIONS,
	SCATTER_SIZE_LABEL,
	scatterHasSignal,
	scatterRawY,
	scatterSizeKey,
	type MetricLens,
} from './lenses'
import { MetricCardShell } from './MetricCardShell.ui'
import type { MetricsRange } from './range'
import { linearFit, perWeek, splitYOutliers } from './scatterViews'
import {
	advanceLensTransition,
	initLensTransition,
	type LensTransitionState,
	lensTransitionSubscriptions,
	reducedMotionStream,
	retargetLensTransition,
} from './useLensTransition.ui'
import { scatterFilterOptionsStream } from './useScatterFilterOptions.ui'
import { usersScatterStream } from './useUsersScatter.ui'

type ScatterData = RiptideApiOutputs['metrics']['usersScatter']
type FilterOptionsData = RiptideApiOutputs['metrics']['scatterFilterOptions']

const LENS_COLOR: Record<MetricLens, string> = {
	commits: 'var(--chart-3)',
	kloc: 'var(--chart-4)',
	prs: 'var(--chart-2)',
}

// Explicit size for the hero chart: aspect-video would make it ~700px tall and push the sections below off the fold.
const SCATTER_CHART_SIZE = 'aspect-auto w-full h-[360px]'

// A literal `Schema.Literals` over `MetricLens`; the page passes one of these.
const MetricLensSchema = Schema.Literals(['commits', 'kloc', 'prs'])

export const SpendScatterCardProps = Schema.Struct({
	class: Schema.optional(Schema.String),
	range: opaque<MetricsRange>(),
	// The active lens decides the y-axis (spend is always x).
	lens: MetricLensSchema,
	// When false, PR figures are structurally zero: the PR tooltip row hides and dot size falls back to another encoding.
	prDataAvailable: Schema.optional(Schema.Boolean),
	// The three filters live in the page's URL; only this card consumes them.
	models: Schema.optional(opaque<string[]>()),
	agents: Schema.optional(opaque<CodingAgent[]>()),
	repos: Schema.optional(opaque<string[]>()),
})
type SpendScatterCardProps = typeof SpendScatterCardProps.Type

// Each dropdown sends the WHOLE filter set up, so the page writes all three search params in one navigation.
export const SpendScatterCardEvents = UiSchema.TaggedEnum({
	RequestedFilters: {
		models: opaque<string[]>(),
		agents: opaque<CodingAgent[]>(),
		repos: opaque<string[]>(),
	},
})

const SpendScatterCardMessage = UiSchema.TaggedEnum({
	ChangedScatterQuery: { result: opaque<QueryObserverResult<ScatterData>>() },
	ChangedFilterOptionsQuery: { result: opaque<QueryObserverResult<FilterOptionsData>>() },
	ChangedMembers: { members: opaque<OrgMembersState>() },
	ChangedReducedMotion: { reduceMotion: Schema.Boolean },
	ChangedLens: {},
	LensTransitionFrame: { run: Schema.Number, t: Schema.Number },
	PickedModels: { models: opaque<string[]>() },
	PickedAgents: { agents: opaque<string[]>() },
	PickedRepos: { repos: opaque<string[]>() },
	PickedPoint: { point: opaque<ScatterDataPoint>() },
})

// What the retargeting effect of `useLensTransition` depended on: it runs again only when one of these changes.
interface Seen {
	readonly data: unknown
	readonly membersSig: string
	readonly lens: MetricLens
	readonly weeksElapsed: number
	readonly key: string
}

const SpendScatterCardModel = Schema.Struct({
	highlightedUserId: Schema.NullOr(Schema.String),
	scatter: Schema.NullOr(opaque<QueryObserverResult<ScatterData>>()),
	filterOptions: Schema.NullOr(opaque<QueryObserverResult<FilterOptionsData>>()),
	members: Schema.NullOr(opaque<OrgMembersState>()),
	reduceMotion: Schema.Boolean,
	// Memoised like the React `useMemo`: only a new date range recomputes it, so `new Date()` cannot churn the points.
	weeksKey: Schema.String,
	weeksElapsed: Schema.Number,
	transition: opaque<LensTransitionState>(),
	seen: opaque<Seen>(),
})
type SpendScatterCardModel = typeof SpendScatterCardModel.Type

const EMPTY: ReadonlyArray<never> = []
const JOIN = '\u0001'

const filtersOf = (props: SpendScatterCardProps): ScatterFilters => ({
	models: props.models ?? [],
	agents: props.agents ?? [],
	repos: props.repos ?? [],
})

const animationKeyOf = (props: SpendScatterCardProps) => `${props.lens}:${props.range.from}:${props.range.to}`

const membersSigOf = (members: OrgMembersState | null) =>
	members === null ? '' : members.members.map((member) => `${member.id}:${member.displayName}`).join(JOIN)

const weeksOf = (data: ScatterData | undefined): { readonly key: string; readonly value: number } => {
	const startDate = data?.startDate
	const endDate = data?.endDate
	return {
		key: `${startDate ?? ''}${JOIN}${endDate ?? ''}`,
		value:
			(startDate && endDate
				? elapsedWeeksInRange(startDate, endDate, new Date(), new Date().getTimezoneOffset())
				: null) ?? 1,
	}
}

// Stable identity matters to the chart, so the points are only rebuilt where the React `useMemo` rebuilt them.
const derive = (props: SpendScatterCardProps, model: SpendScatterCardModel) => {
	const { lens } = props
	const points: ScatterDataPoint[] = (model.scatter?.data?.data ?? [])
		.filter((user) => scatterHasSignal(user, lens))
		.map((user) => ({
			x: user.costUsd,
			y: perWeek(scatterRawY(user, lens), model.weeksElapsed),
			label:
				(model.members === null ? undefined : memberFor(model.members, user.userId))?.displayName ??
				user.userId,
			id: user.userId,
			locAdded: user.locAdded,
			locDeleted: user.locDeleted,
			// Pre-summed so the size encoding can use it as a plain field.
			locChanged: user.locAdded + user.locDeleted,
			commitCount: user.commitCount,
			prsMerged: user.prsMerged,
		}))
	return { points, ...splitYOutliers(points) }
}

// The effect of `useLensTransition`: when its inputs changed, snap or tween toward the new points.
const retargetOf = (props: SpendScatterCardProps, model: SpendScatterCardModel) => {
	const seen: Seen = {
		data: model.scatter?.data,
		membersSig: membersSigOf(model.members),
		lens: props.lens,
		weeksElapsed: model.weeksElapsed,
		key: animationKeyOf(props),
	}
	const last = model.seen
	if (
		last.data === seen.data &&
		last.membersSig === seen.membersSig &&
		last.lens === seen.lens &&
		last.weeksElapsed === seen.weeksElapsed &&
		last.key === seen.key
	) {
		return { transition: model.transition, seen: model.seen }
	}
	const { visible, domain } = derive(props, model)
	return {
		transition: retargetLensTransition(model.transition, {
			points: visible,
			domain,
			key: seen.key,
			reduceMotion: model.reduceMotion,
		}),
		seen,
	}
}

const num = (value: unknown) => (typeof value === 'number' ? value : 0)

const TooltipRow = <Msg>(h: Html.H<Msg>, input: { readonly label: string; readonly value: string }) =>
	h.div
		.class('flex w-full items-center justify-between gap-4')
		.children(
			h.span.class('text-muted-foreground').children(input.label),
			h.span.class('font-mono font-medium tabular-nums text-foreground').children(input.value),
		)

const tooltipExtraOf =
	(input: { readonly prDataAvailable: boolean; readonly filters: ScatterFilters }): ScatterTooltipExtra =>
	(h, point) => [
		TooltipRow(h, { label: 'Lines added', value: num(point.locAdded).toLocaleString() }),
		TooltipRow(h, { label: 'Lines deleted', value: num(point.locDeleted).toLocaleString() }),
		TooltipRow(h, { label: 'Commits', value: num(point.commitCount).toLocaleString() }),
		// Hidden when the org doesn't collect PRs: a literal "0 PRs" for uncollected data would be a lie-by-zero.
		input.prDataAvailable
			? TooltipRow(h, { label: 'PRs merged', value: num(point.prsMerged).toLocaleString() })
			: undefined,
		// Hidden under model/repo filters for the same reason as the KPI cards: they narrow only one side of the division.
		locRatioBlockingFilter(input.filters) === null
			? TooltipRow(h, {
					label: 'Cost / kLOC changed',
					value: costPerKlocLabel(point.x, num(point.locAdded) + num(point.locDeleted)),
				})
			: undefined,
	]

// Picks come back from the dropdown as strings; keep the typed agents it was handed (options and stranded selections).
const agentsOf = (props: SpendScatterCardProps, options: ReadonlyArray<CodingAgent>, picked: ReadonlyArray<string>) => {
	const known = new Map<string, CodingAgent>()
	const selected = props.agents ?? []
	for (const agent of options.concat(selected)) {
		known.set(agent, agent)
	}
	return picked.flatMap((value) => {
		const agent = known.get(value)
		return agent === undefined ? [] : [agent]
	})
}

// The hero scatter: one contributor per dot, token spend on x, the active lens's output on y as a weekly rate. Filters
// (model, agent, repo) apply to this card alone; they come in as props and go back out through `RequestedFilters`, which
// carries the whole set. The highlighted contributor is card-local state.
//   SpendScatterCard(h, { props: { range, lens, prDataAvailable?, models?, agents?, repos?, class? },
//     onEmit: { RequestedFilters: ({ models, agents, repos }) => msg } })
// Draw at most one per view, or give it a `key`.
export const SpendScatterCard = Html.component({
	name: 'SpendScatterCard',
	props: SpendScatterCardProps,
	model: SpendScatterCardModel,
	message: SpendScatterCardMessage,
	events: SpendScatterCardEvents,
}).make({
	init: ($) => {
		const { props } = $
		const weeks = weeksOf(undefined)
		const key = animationKeyOf(props)
		return {
			highlightedUserId: null,
			scatter: null,
			filterOptions: null,
			members: null,
			reduceMotion: false,
			weeksKey: weeks.key,
			weeksElapsed: weeks.value,
			transition: initLensTransition([], [0, 1], key),
			seen: { data: undefined, membersSig: '', lens: props.lens, weeksElapsed: weeks.value, key },
		}
	},
	update: {
		ChangedScatterQuery: ($, { result }) => {
			const weeks = weeksOf(result.data)
			const sameWindow = weeks.key === $.model.weeksKey
			const weeksKey = sameWindow ? $.model.weeksKey : weeks.key
			const weeksElapsed = sameWindow ? $.model.weeksElapsed : weeks.value
			return $.evolve({
				scatter: result,
				weeksKey,
				weeksElapsed,
				...retargetOf($.props, { ...$.model, scatter: result, weeksKey, weeksElapsed }),
			})
		},
		ChangedFilterOptionsQuery: ($, { result }) => $.evolve({ filterOptions: result }),
		ChangedMembers: ($, { members }) => $.evolve({ members, ...retargetOf($.props, { ...$.model, members }) }),
		ChangedReducedMotion: ($, { reduceMotion }) => $.evolve({ reduceMotion }),
		ChangedLens: ($) => $.evolve(retargetOf($.props, $.model)),
		LensTransitionFrame: ($, { run, t }) =>
			$.evolve({ transition: advanceLensTransition($.model.transition, run, t) }),
		PickedModels: ($, { models }) =>
			$.emit(
				SpendScatterCardEvents.RequestedFilters({
					models,
					agents: $.props.agents ?? [],
					repos: $.props.repos ?? [],
				}),
			),
		PickedAgents: ($, { agents }) =>
			$.emit(
				SpendScatterCardEvents.RequestedFilters({
					models: $.props.models ?? [],
					agents: agentsOf($.props, $.model.filterOptions?.data?.agents ?? EMPTY, agents),
					repos: $.props.repos ?? [],
				}),
			),
		PickedRepos: ($, { repos }) =>
			$.emit(
				SpendScatterCardEvents.RequestedFilters({
					models: $.props.models ?? [],
					agents: $.props.agents ?? [],
					repos,
				}),
			),
		PickedPoint: ($, { point }) => {
			const { id } = point
			if (!id) {
				return $.model
			}
			return $.evolve({ highlightedUserId: $.model.highlightedUserId === id ? null : id })
		},
	},
	subscriptions: ({ props, model }) => [
		Subscription.make(
			'SpendScatterCard.scatter',
			[
				props.range.from,
				props.range.to,
				props.range.bucket,
				(props.models ?? []).join(JOIN),
				(props.agents ?? []).join(JOIN),
				(props.repos ?? []).join(JOIN),
			],
			() =>
				usersScatterStream(props.range, filtersOf(props)).pipe(
					Stream.map((result) => SpendScatterCardMessage.ChangedScatterQuery({ result })),
				),
		),
		// Unfiltered, and range-independent: the option lists must not shrink to the current selection.
		Subscription.make(
			'SpendScatterCard.filterOptions',
			scatterFilterOptionsStream().pipe(
				Stream.map((result) => SpendScatterCardMessage.ChangedFilterOptionsQuery({ result })),
			),
		),
		Subscription.make(
			'SpendScatterCard.members',
			orgMembersStream().pipe(Stream.map((members) => SpendScatterCardMessage.ChangedMembers({ members }))),
		),
		Subscription.make(
			'SpendScatterCard.reducedMotion',
			reducedMotionStream.pipe(
				Stream.map((reduceMotion) => SpendScatterCardMessage.ChangedReducedMotion({ reduceMotion })),
			),
		),
		// A lens switch changes no query, so it is announced here; it also fires once on mount, which retargets nothing.
		Subscription.make('SpendScatterCard.lens', [props.lens], () =>
			Stream.make(SpendScatterCardMessage.ChangedLens()),
		),
		...lensTransitionSubscriptions(model.transition, ({ run, t }) =>
			SpendScatterCardMessage.LensTransitionFrame({ run, t }),
		),
	],
	view: (h, model) => {
		const props = h.props
		const { lens } = props
		const prDataAvailable = props.prDataAvailable ?? true
		const filters = filtersOf(props)
		const selectedModels = props.models ?? []
		const selectedAgents = props.agents ?? []
		const selectedRepos = props.repos ?? []

		const scatterData = model.scatter?.data
		const isLoading = model.scatter === null || model.scatter.isLoading
		const filterOptions = model.filterOptions?.data

		const definition = LENS_DEFINITIONS[lens]
		// Dot-size encoding: the lens's usual third variable, unless it would be PR data the org doesn't collect.
		const sizeInfo = prDataAvailable
			? { key: scatterSizeKey(lens), label: SCATTER_SIZE_LABEL[lens] }
			: lens === 'commits'
				? { key: 'locChanged' as const, label: 'lines changed' }
				: { key: 'commitCount' as const, label: 'commits' }

		const { points, outliers, domain } = derive(props, model)
		// Fitted on the DISPLAYED (mid-tween) points so the line sweeps with the dots during a lens switch.
		const displayedPoints = model.transition.display
		const trendLine = linearFit(displayedPoints) ?? undefined

		// Worded around the Tukey fence, not the axis interval: the plotted domain rounds UP from the visible points.
		const outlierNote =
			outliers.length > 0
				? `${outliers.length} outlier${outliers.length === 1 ? '' : 's'} far outside the typical range, pinned at the chart edge as triangles — real values in their tooltips`
				: ''

		const infoNotes: ReadonlyArray<string> = [
			'One dot per contributor; x is token spend, y is the active lens’s output as a weekly rate.',
			`Dot size: ${sizeInfo.label} · gray dots: no recorded spend (the non-adopter baseline).`,
			trendLine ? 'Dashed line: linear fit through the visible points.' : '',
			outlierNote,
			lens === 'kloc'
				? 'The y-axis plots NET lines (added − deleted) so deletion-heavy refactors show below zero, while the $/kLOC ratio divides by CHANGED lines (added + deleted) — a heavy refactorer can plot near zero yet carry a large share of the denominator.'
				: '',
			'Commits known to be human-authored are excluded from the LOC and commit figures everywhere on this page (spend is agent-only, so human lines would understate unit cost); unattributed legacy commits stay. Merged PRs carry no attribution, so $/PR has no such exclusion.',
			'Filters apply to this chart only — each narrows one side of the spend÷output ratios, so the KPI cards and trend ignore them.',
			filterAsymmetryNote(filters, lens === 'prs'),
		]

		const headerAction: View.Input<typeof SpendScatterCardMessage.Type, never> = FilterDropdowns(h, {
			parent: h.div.class('flex flex-row flex-wrap items-center gap-2'),
			dropdowns: [
				{
					key: 'model',
					noun: 'model',
					options: filterOptions?.models ?? [],
					selected: selectedModels,
					onChange: (next) => SpendScatterCardMessage.PickedModels({ models: next }),
				},
				{
					key: 'agent',
					noun: 'agent',
					options: filterOptions?.agents ?? [],
					selected: selectedAgents,
					onChange: (next) => SpendScatterCardMessage.PickedAgents({ agents: next }),
				},
				{
					key: 'repo',
					noun: 'repo',
					options: filterOptions?.repos ?? [],
					selected: selectedRepos,
					onChange: (next) => SpendScatterCardMessage.PickedRepos({ repos: next }),
				},
			],
		})

		return MetricCardShell(h, {
			class: props.class,
			title: definition.scatterTitle,
			question: definition.scatterQuestion,
			captionSuffix: filterSummary(filters),
			startDate: scatterData?.startDate,
			endDate: scatterData?.endDate,
			sentryComponent: 'SpendScatterCard',
			error: model.scatter?.error,
			isLoading,
			isEmpty: !isLoading && points.length === 0,
			infoNotes,
			headerAction,
			children: ScatterChart(h, {
				key: 'chart',
				props: {
					id: 'spend-scatter-chart',
					data: displayedPoints,
					config: { points: { label: 'Users', color: LENS_COLOR[lens] } },
					className: SCATTER_CHART_SIZE,
					seriesKey: 'points',
					xLabel: 'Token spend (USD)',
					yLabel: definition.yAxisLabel,
					xFormatter: (value) => `$${value.toFixed(2)}`,
					xTickFormatter: formatUsdCompact,
					yFormatter: (value) => (Number.isInteger(value) ? value.toLocaleString() : value.toFixed(1)),
					yTickFormatter: formatCompact,
					sizeKey: sizeInfo.key,
					pointFill: (point) => (point.x === 0 ? 'var(--color-muted-foreground)' : undefined),
					yDomain: domain,
					showZeroLine: lens === 'kloc',
					edgeMarkers: outliers.length > 0 ? outliers : undefined,
					trendLine,
					showAxisTitles: true,
					showPointLabels: true,
					highlightedId: model.highlightedUserId,
					clickable: true,
					tooltipExtra: tooltipExtraOf({ prDataAvailable, filters }),
				},
				onEmit: { Picked: ({ point }) => SpendScatterCardMessage.PickedPoint({ point }) },
			}),
		})
	},
})
