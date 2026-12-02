import { Command, Component, Subscription, UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { RANGE_HISTORY_DAYS } from '@humanlayer/riptide-api-contract/api/metrics/range'
import type { TokenUseMeasure } from '@humanlayer/riptide-api-contract/api/metrics/tokenUseByTask'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import type { CodingAgent } from '@humanlayer/schemas/coding-agent'
import { ChartLoadingState } from '@humanlayer/ui/components/charts/chart-states.ui'
import { Tabs, TabsContent, TabsList, TabsRoot, TabsTrigger } from '@humanlayer/ui/components/tabs.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Effect, Schema, Stream } from 'effect'

import { AgentCommitsByRepoCard } from '@/components/metrics/AgentCommitsByRepoCard.ui'
import { AttributionWarmUp } from '@/components/metrics/AttributionWarmUp.ui'
import { parseLocalDay } from '@/components/metrics/clientBuckets'
import { CommitTrackingCallout, SampleChartPreview } from '@/components/metrics/CommitTrackingCallout.ui'
import { CostPerKlocByModelCard } from '@/components/metrics/CostPerKlocByModelCard.ui'
import { formatUsdWhole } from '@/components/metrics/kpis'
import { availableLenses, lensesWithDenominator, type MetricLens, resolveLens } from '@/components/metrics/lenses'
import { adoptionLocked, efficiencyLocked } from '@/components/metrics/locks'
import { MetricsKpiRow } from '@/components/metrics/MetricsKpiRow.ui'
import { ModelSpendCard } from '@/components/metrics/ModelSpendCard.ui'
import { ModeSpendCard } from '@/components/metrics/ModeSpendCard.ui'
import {
	attributionPending,
	type MetricsBucket,
	type MetricsRange,
	rangeBounds,
	rangeFromSearch,
	rangeLengthDays,
	resolveRange,
	searchFromRange,
	todayKey,
	withBucket,
} from '@/components/metrics/range'
import { RangeControls } from '@/components/metrics/RangeControls.ui'
import { AdoptionSample, EfficiencySample } from '@/components/metrics/SampleMetrics.ui'
import { SpendScatterCard } from '@/components/metrics/SpendScatterCard.ui'
import { StageSpendCard } from '@/components/metrics/StageSpendCard.ui'
import type { TokenUseLens, TokenUseSplit } from '@/components/metrics/tokenUse'
import { TokenUseByTaskCard } from '@/components/metrics/TokenUseByTaskCard.ui'
import { UnitCostTrendCard } from '@/components/metrics/UnitCostTrendCard.ui'
import { rangeOverviewStream } from '@/components/metrics/useRangeOverview.ui'
import { UserModeSpendCard } from '@/components/metrics/UserModeSpendCard.ui'
import { UserStageSpendCard } from '@/components/metrics/UserStageSpendCard.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { navigate, readRouter, routerStateStream } from '@/effect-ui/router.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'

import {
	type advancedMetricsSearchSchema,
	cappedFilter,
	METRICS_TABS,
	type MetricsTab,
	SCATTER_FILTER_CAPS,
	TAB_LABELS,
} from './advanced-metrics'

type Search = ReturnType<typeof advancedMetricsSearchSchema.parse>
type Overview = RiptideApiOutputs['metrics']['rangeOverview']
type OverviewResult = QueryObserverResult<Overview>

type SearchChange = Partial<{
	tab: MetricsTab
	lens: MetricLens
	range: MetricsRange
	scatterFilters: { models?: string[]; agents?: CodingAgent[]; repos?: string[] }
}>

type TokenUseChange = Partial<{
	tokenLens: TokenUseLens
	tokenMeasure: TokenUseMeasure
	tokenSplit: TokenUseSplit
	tokenSearch: string
}>

const LensSchema = Schema.Literals(['commits', 'kloc', 'prs'])

const AdvancedMetricsMessage = UiSchema.TaggedEnum({
	ChangedAuthLoading: { isLoading: Schema.Boolean },
	ChangedUserInfo: { userInfo: opaque<UserInfoState>() },
	ChangedSearch: { search: opaque<Search>() },
	ChangedOverview: { overview: opaque<OverviewResult>() },
	// `setSearch({ tab })`.
	RequestedChangeTab: { tab: Schema.String },
	// `setSearch({ lens })`.
	RequestedChangeLens: { lens: LensSchema },
	// `setRange(next)`.
	RequestedChangeRange: { range: opaque<MetricsRange>() },
	// `setBucket(bucket)`.
	RequestedChangeBucket: { bucket: opaque<MetricsBucket>() },
	// `setSearch({ scatterFilters })`.
	RequestedChangeFilters: {
		models: opaque<string[]>(),
		agents: opaque<CodingAgent[]>(),
		repos: opaque<string[]>(),
	},
	// `setTokenUse(next)`.
	RequestedChangeTokenUse: { change: opaque<TokenUseChange>() },
})

type Message = Schema.Schema.Type<typeof AdvancedMetricsMessage>

// The search the page writes for `setSearch(next)`; a stale `weeks` beside an explicit from/to would make the URL contradict itself.
const searchEditOf =
	(next: SearchChange) =>
	(prev: Search): Search => {
		const nextSearch: Search = { ...prev, weeks: undefined }
		if (next.tab) {
			nextSearch.tab = next.tab
		}
		if (next.lens) {
			nextSearch.lens = next.lens
		}
		if (next.scatterFilters) {
			nextSearch.models = cappedFilter(next.scatterFilters.models, SCATTER_FILTER_CAPS.models)
			nextSearch.agents = cappedFilter(next.scatterFilters.agents, SCATTER_FILTER_CAPS.agents)
			nextSearch.repos = cappedFilter(next.scatterFilters.repos, SCATTER_FILTER_CAPS.repos)
		}
		if (next.range) {
			const rangeSearch = searchFromRange(next.range)
			nextSearch.from = rangeSearch.from
			nextSearch.to = rangeSearch.to
			nextSearch.bucket = rangeSearch.bucket
		}
		return nextSearch
	}

// `navigate({ to: '/admin/advanced-metrics', search: edit, replace: true })`.
const EditSearch = Command.make(
	'cloud/admin-advanced-metrics/EditSearch',
	{ args: { edit: opaque<(prev: Search) => Search>() } },
	({ edit }) =>
		navigate({
			to: '/admin/advanced-metrics',
			// SAFETY: `edit` maps the page's own validated search to the same shape; the router types `prev` per route.
			search: (prev) => edit(prev as Search),
			replace: true,
		}).pipe(Effect.as(Component.noop)),
)

const tabOf = (value: string): MetricsTab | undefined => METRICS_TABS.find((tab) => tab === value)

// The requested range, resolved against the bounds the overview allows.
const rangeStateOf = (search: Search, overview: Overview | undefined, today: string) => {
	const requested = rangeFromSearch(search, today)
	const bounds = rangeBounds(overview, requested.bucket, today)
	return { bounds, range: resolveRange(requested, bounds) }
}

const pageShell = (h: Html.H<Message>) => h.div.class('flex flex-col gap-6 p-6 min-h-0 grow overflow-auto')

// The route's page (`routes/admin/advanced-metrics.tsx`'s `AdvancedMetricsPage`): the range controls and the four tabs of cards.
// Its queries start only once the viewer is known to be in the audience, as React mounted `AdvancedMetricsContent` after the guard.
// Draw it as `AdvancedMetricsRoute(h, { props: {} })`.
export const AdvancedMetricsRoute = Html.component({
	name: 'AdvancedMetricsRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({
		authLoading: Schema.Boolean,
		userInfo: Schema.NullOr(opaque<UserInfoState>()),
		search: opaque<Search>(),
		overview: Schema.NullOr(opaque<OverviewResult>()),
	}),
	message: AdvancedMetricsMessage,
	restore: false,
}).make({
	init: () => ({
		authLoading: readBridge(AuthBridge).isLoading,
		userInfo: null,
		// SAFETY: the router ran this route's `validateSearch` before the page mounted.
		search: readRouter().state.location.search as Search,
		overview: null,
	}),
	update: {
		ChangedAuthLoading: ($, { isLoading }) => $.evolve({ authLoading: isLoading }),
		ChangedUserInfo: ($, { userInfo }) => $.evolve({ userInfo }),
		ChangedSearch: ($, { search }) => $.evolve({ search }),
		ChangedOverview: ($, { overview }) => $.evolve({ overview }),
		RequestedChangeTab: ($, { tab }) => {
			const next = tabOf(tab)
			return next === undefined ? $ : $.run(EditSearch.make({ edit: searchEditOf({ tab: next }) }))
		},
		RequestedChangeLens: ($, { lens }) => $.run(EditSearch.make({ edit: searchEditOf({ lens }) })),
		RequestedChangeRange: ($, { range }) => $.run(EditSearch.make({ edit: searchEditOf({ range }) })),
		RequestedChangeBucket: ($, { bucket }) => {
			const today = todayKey()
			const overview = $.model.overview?.data
			const { range } = rangeStateOf($.model.search, overview, today)
			if (!range) {
				return $
			}
			// Bounds for the target bucket: floor and end differ per bucket, so re-snapping against the current bucket's bounds lands the handles a bucket out.
			const next = withBucket(range, bucket, rangeBounds(overview, bucket, today))
			return $.run(EditSearch.make({ edit: searchEditOf({ range: next }) }))
		},
		RequestedChangeFilters: ($, { models, agents, repos }) =>
			$.run(EditSearch.make({ edit: searchEditOf({ scatterFilters: { models, agents, repos } }) })),
		RequestedChangeTokenUse: ($, { change }) =>
			$.run(EditSearch.make({ edit: (prev) => ({ ...prev, ...change }) })),
	},
	subscriptions: ({ model }) => {
		const infoLoading = model.userInfo === null || model.userInfo.isLoading
		const guarded = !model.authLoading && !infoLoading
		const visible = model.userInfo?.advancedMetricsVisible === true
		return [
			Subscription.make(
				'advanced-metrics-auth',
				bridgeStream(AuthBridge).pipe(
					Stream.map((auth) => auth.isLoading),
					Stream.changes,
					Stream.map((isLoading) => AdvancedMetricsMessage.ChangedAuthLoading({ isLoading })),
				),
			),
			Subscription.make(
				'advanced-metrics-user-info',
				userInfoStream().pipe(Stream.map((userInfo) => AdvancedMetricsMessage.ChangedUserInfo({ userInfo }))),
			),
			Subscription.make(
				'advanced-metrics-search',
				routerStateStream((state) => state.location.search).pipe(
					Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
					// SAFETY: the router ran this route's `validateSearch` before the page mounted.
					Stream.map((search) => AdvancedMetricsMessage.ChangedSearch({ search: search as Search })),
				),
			),
			guarded &&
				visible &&
				Subscription.make(
					'advanced-metrics-overview',
					rangeOverviewStream().pipe(
						Stream.map((overview) => AdvancedMetricsMessage.ChangedOverview({ overview })),
					),
				),
			// `navigate({ to: '/metrics' })` for a viewer outside the audience.
			guarded &&
				!visible &&
				Subscription.make(
					'advanced-metrics-redirect',
					Stream.fromEffect(navigate({ to: '/metrics' })).pipe(Stream.drain),
				),
		]
	},
	view: (h, model) => {
		const { userInfo, search, overview: overviewResult } = model
		if (model.authLoading || userInfo === null || userInfo.isLoading || !userInfo.advancedMetricsVisible) {
			return View.text('')
		}

		const { commitTrackingEnabled, prTrackingEnabled } = userInfo
		const overview = overviewResult?.data
		const today = todayKey()
		const { bounds, range } = rangeStateOf(search, overview, today)

		const commitAttributionPending = commitTrackingEnabled && attributionPending(overview)

		const efficiencyIsLocked = efficiencyLocked({ commitTrackingEnabled, prTrackingEnabled })
		const adoptionIsLocked = adoptionLocked({ commitTrackingEnabled, prTrackingEnabled })
		const modelRatioUnavailable = efficiencyIsLocked || commitAttributionPending

		const lenses = lensesWithDenominator(
			availableLenses({ commitTrackingEnabled, prTrackingEnabled }),
			commitAttributionPending,
		)
		const lens = resolveLens(search.lens, lenses)

		const waitingOnAttribution = commitAttributionPending && lenses.length === 0

		// Without the overview the coverage floor is unknown, and the cards would paint uncovered unit costs before the warm-up replaces them.
		if (overviewResult === null || overviewResult.isLoading) {
			return pageShell(h).children(
				h.h1.class('text-2xl font-semibold').children('Advanced Metrics'),
				ChartLoadingState(h),
			)
		}

		if (bounds.empty || range === null) {
			const startsOn = overview?.attributionStartDate ? parseLocalDay(overview.attributionStartDate) : null
			const unlocksOn = bounds.floor ? parseLocalDay(bounds.floor) : null
			return pageShell(h).children(
				h.h1.class('text-2xl font-semibold').children('Advanced Metrics'),
				AttributionWarmUp(h, { coverageStart: startsOn, unlocksOn, historyDays: RANGE_HISTORY_DAYS }),
			)
		}

		const rangeSpendUsd = overview
			? overview.days.reduce(
					(total, day) => (day.date >= range.from && day.date <= range.to ? total + day.costUsd : total),
					0,
				)
			: 0
		const rangeDays = rangeLengthDays(range)

		const efficiencyTop = () => {
			if (efficiencyIsLocked) {
				return [
					CommitTrackingCallout(h, {
						props: {
							title: 'What did all those tokens actually build?',
							description:
								"Turn on commit tracking to set spend against output: cost per commit, per 1,000 lines changed, per merged pull request. Find which models return the most code per dollar, which repositories absorb the most spend, and whether the ratio is improving week over week. Metadata only — no source code leaves a member's machine.",
							recordedSpend:
								Math.round(rangeSpendUsd) > 0 && rangeDays !== null
									? { usd: formatUsdWhole(rangeSpendUsd), days: rangeDays }
									: undefined,
						},
					}),
					SampleChartPreview(h, { children: [EfficiencySample(h)] }),
				]
			}
			if (waitingOnAttribution) {
				return [AttributionWarmUp(h, { coverageStart: null, unlocksOn: null, historyDays: RANGE_HISTORY_DAYS })]
			}
			return [
				MetricsKpiRow(h, {
					props: { range, lenses, lens },
					onEmit: {
						RequestedChangeLens: ({ lens: next }) =>
							AdvancedMetricsMessage.RequestedChangeLens({ lens: next }),
					},
				}),
				// grid-cols-1 is load-bearing: an implicit auto column honors the charts' ~640px min-content width and overflows phones.
				h.div.class('grid grid-cols-1 gap-6 lg:grid-cols-5').children(
					SpendScatterCard(h, {
						props: {
							class: 'lg:col-span-3',
							range,
							lens,
							prDataAvailable: prTrackingEnabled,
							models: search.models,
							agents: search.agents,
							repos: search.repos,
						},
						onEmit: {
							RequestedFilters: ({ models, agents, repos }) =>
								AdvancedMetricsMessage.RequestedChangeFilters({ models, agents, repos }),
						},
					}),
					UnitCostTrendCard(h, { props: { class: 'lg:col-span-2', range, lens } }),
				),
			]
		}

		const adoptionBody = () => {
			if (adoptionIsLocked) {
				return [
					CommitTrackingCallout(h, {
						props: {
							title: 'Which repositories are your agents actually shipping to?',
							description:
								"Turn on commit tracking to rank every repository by the agent commits landing in it, and see where adoption is real rather than assumed. Metadata only — no source code leaves a member's machine.",
						},
					}),
					SampleChartPreview(h, { children: [AdoptionSample(h)] }),
				]
			}
			if (commitAttributionPending) {
				return [AttributionWarmUp(h, { coverageStart: null, unlocksOn: null, historyDays: RANGE_HISTORY_DAYS })]
			}
			return [AgentCommitsByRepoCard(h, { props: { range } })]
		}

		const tokenUse = (change: TokenUseChange) => AdvancedMetricsMessage.RequestedChangeTokenUse({ change })

		return pageShell(h).children(
			h.h1.class('text-2xl font-semibold').children('Advanced Metrics'),
			RangeControls(h, {
				range,
				bounds,
				overview,
				onRangeChange: (next) => AdvancedMetricsMessage.RequestedChangeRange({ range: next }),
				onBucketChange: (bucket) => AdvancedMetricsMessage.RequestedChangeBucket({ bucket }),
			}),
			Tabs(h, {
				props: { value: search.tab, variant: 'underline', tabs: METRICS_TABS.map((value) => ({ value })) },
				onEmit: { Selected: ({ value }) => AdvancedMetricsMessage.RequestedChangeTab({ tab: value }) },
				view: (tabs) =>
					TabsRoot(h, tabs, { class: 'gap-6' }).children(
						TabsList(h, tabs, { class: 'h-9 w-full border-border border-b' }).children(
							METRICS_TABS.map((value) => TabsTrigger(h, tabs, { value }).children(TAB_LABELS[value])),
						),
						TabsContent(h, tabs, { value: 'efficiency', class: 'flex flex-col gap-6' })?.children(
							...efficiencyTop(),
							h.div
								.class(cn('grid grid-cols-1 gap-6', !modelRatioUnavailable && 'md:grid-cols-2'))
								.children(
									ModelSpendCard(h, { props: { range } }),
									modelRatioUnavailable
										? null
										: CostPerKlocByModelCard(h, { props: { range, lens } }),
								),
						),
						TabsContent(h, tabs, { value: 'workflow', class: 'flex flex-col gap-6' })?.children(
							// `xl`: a ranked row needs ~320px of card content, and at `lg` with the sidebar open each card holds ~268px.
							h.div
								.class('grid grid-cols-1 gap-6 xl:grid-cols-2')
								.children(
									StageSpendCard(h, { props: { range } }),
									ModeSpendCard(h, { props: { range } }),
								),
							h.div
								.class('grid grid-cols-1 gap-6 xl:grid-cols-2')
								.children(
									UserStageSpendCard(h, { props: { range } }),
									UserModeSpendCard(h, { props: { range } }),
								),
						),
						TabsContent(h, tabs, { value: 'tasks', class: 'flex flex-col gap-6' })?.children(
							TokenUseByTaskCard(h, {
								props: {
									range,
									lens: search.tokenLens,
									measure: search.tokenMeasure,
									split: search.tokenSplit,
									search: search.tokenSearch,
								},
								onEmit: {
									RequestedChangeLens: ({ lens: tokenLens }) => tokenUse({ tokenLens }),
									RequestedChangeMeasure: ({ measure: tokenMeasure }) => tokenUse({ tokenMeasure }),
									RequestedChangeSplit: ({ split: tokenSplit }) => tokenUse({ tokenSplit }),
									RequestedChangeSearch: ({ search: tokenSearch }) => tokenUse({ tokenSearch }),
								},
							}),
						),
						TabsContent(h, tabs, { value: 'adoption', class: 'flex flex-col gap-6' })?.children(
							...adoptionBody(),
						),
					),
			}),
		)
	},
})
