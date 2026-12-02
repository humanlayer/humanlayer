import { Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import type { ChartConfigUi } from '@humanlayer/ui/components/chart.ui'
import { StackedBarChart } from '@humanlayer/ui/components/charts/stacked-bar-chart.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Schema, Stream } from 'effect'

import { apiQueryStream } from '@/effect-ui/query.ui'

import { chartHeight, repoLabel, sortByTotalDesc, tierTotals } from './commitsByRepo'
import { MetricCardShell } from './MetricCardShell.ui'
import type { MetricsRange } from './range'

type AgentCommitsByRepoData = RiptideApiOutputs['metrics']['agentCommitsByRepo']

export const AgentCommitsByRepoCardProps = Schema.Struct({
	class: Schema.optional(Schema.String),
	range: opaque<MetricsRange>(),
})

const AgentCommitsByRepoCardMessage = UiSchema.TaggedEnum({
	ChangedQuery: { result: opaque<QueryObserverResult<AgentCommitsByRepoData>>() },
})

const config: ChartConfigUi = {
	confirmed: {
		label: 'Confirmed',
		color: 'var(--chart-1)',
	},
	inferred: {
		label: 'Inferred',
		color: 'var(--chart-3)',
	},
}

// HumanLayer commits per repository over the window: ranked horizontal bars, absolute counts, two attribution tiers.
// `AgentCommitsByRepoCard(h, { props: { range, class? } })`. Draw at most one per view, or give it a `key`.
export const AgentCommitsByRepoCard = Html.component({
	name: 'AgentCommitsByRepoCard',
	props: AgentCommitsByRepoCardProps,
	model: Schema.Struct({ result: Schema.NullOr(opaque<QueryObserverResult<AgentCommitsByRepoData>>()) }),
	message: AgentCommitsByRepoCardMessage,
}).make({
	init: () => ({ result: null }),
	update: {
		ChangedQuery: ($, { result }) => $.evolve({ result }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('AgentCommitsByRepoCard.query', [props.range.from, props.range.to, props.range.bucket], () =>
			apiQueryStream((api) =>
				api.queryClient.metrics.agentCommitsByRepo.queryOptions({
					input: { ...props.range, timezoneOffset: new Date().getTimezoneOffset() },
				}),
			).pipe(Stream.map((result) => AgentCommitsByRepoCardMessage.ChangedQuery({ result }))),
		),
	],
	view: (h, model) => {
		const data = model.result?.data
		const isLoading = model.result === null || model.result.isLoading

		const rows = sortByTotalDesc(data?.data ?? [])
		const chartData = rows.map((row) => ({
			repo: row.repoFullName,
			confirmed: row.confirmedCount,
			inferred: row.inferredCount,
		}))
		const tiers = tierTotals(data?.data ?? [])

		return MetricCardShell(h, {
			class: h.props.class,
			title: 'HumanLayer commits per repo',
			question: 'Where is agent usage concentrated?',
			startDate: data?.startDate,
			endDate: data?.endDate,
			sentryComponent: 'AgentCommitsByRepoCard',
			error: model.result?.error,
			isLoading,
			isEmpty: !isLoading && rows.length === 0,
			infoNotes: [
				'Agent-attributed commits over the window, ranked by repo.',
				tiers.total > 0
					? `${tiers.confirmed.toLocaleString()} confirmed (commit trailer names the session) · ${tiers.inferred.toLocaleString()} inferred (line-overlap heuristic).`
					: '',
				'Absolute counts, not a share of all commits. Observed commits only — a repo missing here isn’t necessarily agent-free.',
			],
			// SAFETY: StackedBarChart's `any` requirement comes from its customTick type, which is unset here; it needs nothing.
			children: StackedBarChart(h, {
				key: 'chart',
				props: {
					id: 'agent-commits-by-repo-chart',
					data: chartData,
					xDataKey: 'repo',
					yDataKeys: ['confirmed', 'inferred'],
					config,
					orientation: 'vertical',
					labelFormat: (value) => repoLabel(typeof value === 'string' ? value : ''),
					valueFormat: (value) => value.toLocaleString(),
					allowDecimals: false,
					yAxisWidth: 180,
					// w-full defeats ChartContainer's `aspect-video justify-center`; aspect-auto kills the ratio's min-content width.
					className: 'aspect-auto w-full',
					style: { height: `${chartHeight(chartData.length)}px` },
				},
			}) as View.Child<typeof AgentCommitsByRepoCardMessage.Type, never>,
		})
	},
})
