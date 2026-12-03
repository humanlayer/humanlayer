import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '@humanlayer/ui/components/avatar.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@humanlayer/ui/components/card.ui'
import { ChartEmptyState, ChartLoadingState } from '@humanlayer/ui/components/charts/chart-states.ui'
import { InteractiveLineChart } from '@humanlayer/ui/components/charts/interactive-line-chart.ui'
import type { WeekRange } from '@humanlayer/ui/components/charts/week-range-selector.ui'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@humanlayer/ui/components/table.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Effect, Schema, Stream } from 'effect'
import { Download } from 'lucide'

import { apiQueryStream } from '@/effect-ui/query.ui'
import { navigate } from '@/effect-ui/router.ui'

import { CaptureMetricCardError } from './MetricCardShell.ui'

// Max number of user lines drawn per chart. The legend below each chart is
// scrollable so it can hold every plotted user without bounding the card height.
export const TOP_N = 10

export type HeatmapUser = {
	userId: string
	displayName: string
	profilePictureUrl?: string
	values: number[]
	total: number
}

export type MetricKey = 'sessions' | 'comments' | 'collaborationOutbound' | 'collaborationInbound'

export type MetricData = {
	generatedAt: string
	weekStarts: string[]
	users: HeatmapUser[]
}

export const METRICS: Array<{ key: MetricKey; title: string; description: string }> = [
	{ key: 'sessions', title: 'Sessions', description: 'Weekly sessions per user' },
	{ key: 'comments', title: 'Comments', description: 'Weekly comments per user' },
	{ key: 'collaborationOutbound', title: 'Collaboration (out)', description: 'Comments written on others’ docs' },
	{ key: 'collaborationInbound', title: 'Collaboration (in)', description: 'Comments received on your docs' },
]

// Cycle the theme's chart tokens so line colors track the active terminal theme.
const CHART_COLORS = 6
export function lineColor(index: number): string {
	return `var(--chart-${(index % CHART_COLORS) + 1})`
}

// Escape a value for CSV: wrap in quotes when it contains a comma, quote, or
// newline, doubling any embedded quotes.
function csvCell(value: string | number): string {
	const str = String(value)
	return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str
}

function buildCsv(dataByMetric: Partial<Record<MetricKey, MetricData>>, weekStarts: string[]): string {
	const header = [
		'userId',
		'displayName',
		'weekStart',
		'sessions',
		'comments',
		'collaborationOutbound',
		'collaborationInbound',
	]
	const rows = [header.join(',')]
	const users = new Map<string, { displayName: string; metrics: Partial<Record<MetricKey, number[]>> }>()
	for (const metric of METRICS) {
		for (const u of dataByMetric[metric.key]?.users ?? []) {
			const entry = users.get(u.userId) ?? { displayName: u.displayName, metrics: {} }
			entry.metrics[metric.key] = u.values
			users.set(u.userId, entry)
		}
	}
	for (const [userId, u] of users) {
		weekStarts.forEach((week, i) => {
			rows.push(
				[
					csvCell(userId),
					csvCell(u.displayName),
					csvCell(week),
					u.metrics.sessions?.[i] ?? 0,
					u.metrics.comments?.[i] ?? 0,
					u.metrics.collaborationOutbound?.[i] ?? 0,
					u.metrics.collaborationInbound?.[i] ?? 0,
				].join(','),
			)
		})
	}
	return rows.join('\n')
}

export function downloadCsv(
	dataByMetric: Partial<Record<MetricKey, MetricData>>,
	weekStarts: string[],
	weeks: WeekRange,
): void {
	const csv = buildCsv(dataByMetric, weekStarts)
	const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
	const url = URL.createObjectURL(blob)
	const link = document.createElement('a')
	link.href = url
	link.download = `active-users-${weeks}w-${new Date().toISOString().slice(0, 10)}.csv`
	document.body.appendChild(link)
	link.click()
	document.body.removeChild(link)
	URL.revokeObjectURL(url)
}

export function initialsOf(displayName: string): string {
	return displayName
		.split(' ')
		.map((n) => n[0])
		.join('')
		.toUpperCase()
		.slice(0, 2)
}

function formatShortDate(date: Date): string {
	return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

export function formatWeekPeriod(weekStarts: string[]): string {
	const firstWeek = weekStarts[0]
	const lastWeek = weekStarts.at(-1)
	if (!firstWeek || !lastWeek) return 'the weekly charts period'

	const start = new Date(`${firstWeek}T00:00:00`)
	const end = new Date(`${lastWeek}T00:00:00`)
	end.setDate(end.getDate() + 6)

	return `${formatShortDate(start)} - ${formatShortDate(end)}`
}

type MetricResult = QueryObserverResult<MetricData, unknown>
type Results = Partial<Record<MetricKey, MetricData>>

const MetricKeySchema = Schema.Literals(['sessions', 'comments', 'collaborationOutbound', 'collaborationInbound'])
const ResultSchema = Schema.NullOr(opaque<MetricResult>())

export const ActiveUsersChartsCardProps = Schema.Struct({
	class: Schema.optional(Schema.String),
	weeks: Schema.Literals([4, 8, 12]),
})

const ActiveUsersChartsCardMessage = UiSchema.TaggedEnum({
	ChangedQuery: { metric: MetricKeySchema, result: opaque<MetricResult>() },
	ClickedDownload: {},
	ClickedUser: { userId: Schema.String },
})

const DownloadActiveUsersCsv = Command.make(
	'cloud/metrics/DownloadActiveUsersCsv',
	{ args: { dataByMetric: opaque<Results>(), weekStarts: opaque<ReadonlyArray<string>>(), weeks: Schema.Number } },
	({ dataByMetric, weekStarts, weeks }) =>
		Effect.sync(() => {
			// SAFETY: `weeks` comes from the component's `WeekRange` prop.
			downloadCsv(dataByMetric, [...weekStarts], weeks as WeekRange)
			return Component.noop
		}),
)

const OpenUser = Command.make('cloud/metrics/OpenUser', { args: { userId: Schema.String } }, ({ userId }) =>
	navigate({ to: '/admin/users', search: { userId } }).pipe(Effect.as(Component.noop)),
)

const stream = (metric: MetricKey, weeks: WeekRange) => {
	const input = { weeks, timezoneOffset: new Date().getTimezoneOffset(), limit: TOP_N }
	const results = {
		sessions: apiQueryStream((api) => api.queryClient.metrics.activeUsersSessions.queryOptions({ input })),
		comments: apiQueryStream((api) => api.queryClient.metrics.activeUsersComments.queryOptions({ input })),
		collaborationOutbound: apiQueryStream((api) =>
			api.queryClient.metrics.activeUsersCollaborationOutbound.queryOptions({ input }),
		),
		collaborationInbound: apiQueryStream((api) =>
			api.queryClient.metrics.activeUsersCollaborationInbound.queryOptions({ input }),
		),
	}[metric]
	return results.pipe(Stream.map((result) => ActiveUsersChartsCardMessage.ChangedQuery({ metric, result })))
}

const dataOf = (result: MetricResult | null) => result?.data

// Active users per week: a top-users table, and one line chart per metric. Cards of one view need one of these at most.
// `ActiveUsersChartsCard(h, { props: { weeks, class? } })`.
export const ActiveUsersChartsCard = Html.component({
	name: 'ActiveUsersChartsCard',
	props: ActiveUsersChartsCardProps,
	model: Schema.Struct({
		sessions: ResultSchema,
		comments: ResultSchema,
		collaborationOutbound: ResultSchema,
		collaborationInbound: ResultSchema,
	}),
	message: ActiveUsersChartsCardMessage,
}).make({
	init: () => ({ sessions: null, comments: null, collaborationOutbound: null, collaborationInbound: null }),
	update: {
		ChangedQuery: ($, { metric, result }) => $.evolve({ [metric]: result }),
		ClickedDownload: ($) => {
			const dataByMetric = dataByMetricOf($.model)
			return $.run(
				DownloadActiveUsersCsv.make({
					dataByMetric,
					weekStarts: weekStartsOf(dataByMetric),
					weeks: $.props.weeks,
				}),
			)
		},
		ClickedUser: ($, { userId }) => $.run(OpenUser.make({ userId })),
	},
	subscriptions: ({ props }) =>
		METRICS.map(({ key }) =>
			Subscription.make(`ActiveUsersChartsCard.${key}`, [props.weeks], ([weeks]) =>
				// SAFETY: the dependency is the `weeks` prop, a `WeekRange`.
				stream(key, weeks as WeekRange),
			),
		),
	view: (h, model) => {
		const dataByMetric = dataByMetricOf(model)
		const weekStarts = weekStartsOf(dataByMetric)
		const error = [model.sessions, model.comments, model.collaborationOutbound, model.collaborationInbound]
			.map((result) => result?.error)
			.find((candidate) => candidate !== null && candidate !== undefined)
		const isTopUsersLoading = loadingOf(model.sessions) || loadingOf(model.comments)

		if (error) {
			return Card(h, { class: cn('p-4', h.props.class) })
				.onMount(CaptureMetricCardError({ error, component: 'ActiveUsersChartsCard', errorCode: 'unknown' }))
				.children(
					CardHeader(h).children(
						CardTitle(h).children('Active Users'),
						CardDescription(h).children('Unable to load'),
					),
					CardContent(h).children(
						h.p
							.class('text-muted-foreground')
							.children('Something went wrong loading these charts. Please try again later.'),
					),
				)
		}

		const canDownload =
			Object.values(dataByMetric).some((data) => (data?.users.length ?? 0) > 0) && weekStarts.length > 0

		return h.div.class(cn('flex flex-col gap-3', h.props.class)).children(
			h.div.class('flex items-center justify-between').children(
				h.h2.class('text-lg font-semibold').children('Active Users'),
				Button(h, { variant: 'outline', size: 'sm' })
					.disabled(!canDownload)
					.on('click', () => ActiveUsersChartsCardMessage.ClickedDownload())
					.children(Icon(h, 'Download', Download), 'Download CSV'),
			),
			h.div.class('grid gap-6 md:grid-cols-2 lg:grid-cols-3').children(
				TopUsersTable(h, {
					sessionsUsers: dataByMetric.sessions?.users ?? [],
					commentsUsers: dataByMetric.comments?.users ?? [],
					weekStarts: dataByMetric.sessions?.weekStarts ?? [],
					isLoading: isTopUsersLoading,
					class: 'lg:row-span-2',
					onOpenUser: (userId) => ActiveUsersChartsCardMessage.ClickedUser({ userId }),
				}),
				...METRICS.map((metric) =>
					MetricLineTile(h, {
						title: metric.title,
						description: metric.description,
						metricKey: metric.key,
						data: dataByMetric[metric.key],
						isLoading: loadingOf(model[metric.key]),
					}),
				),
			),
		)
	},
})

// A query that has not reported yet is loading, as React's first render was.
const loadingOf = (result: MetricResult | null) => result === null || result.isLoading

const dataByMetricOf = (model: {
	readonly sessions: MetricResult | null
	readonly comments: MetricResult | null
	readonly collaborationOutbound: MetricResult | null
	readonly collaborationInbound: MetricResult | null
}): Results => ({
	sessions: dataOf(model.sessions),
	comments: dataOf(model.comments),
	collaborationOutbound: dataOf(model.collaborationOutbound),
	collaborationInbound: dataOf(model.collaborationInbound),
})

const weekStartsOf = (dataByMetric: Results): ReadonlyArray<string> =>
	dataByMetric.sessions?.weekStarts ??
	dataByMetric.comments?.weekStarts ??
	dataByMetric.collaborationOutbound?.weekStarts ??
	dataByMetric.collaborationInbound?.weekStarts ??
	[]

const UserAvatar = <Msg>(
	h: Html.H<Msg>,
	input: { readonly key: string; readonly user: HeatmapUser; readonly size: string; readonly fallbackClass: string },
) =>
	Avatar(h, {
		key: input.key,
		props: { src: input.user.profilePictureUrl ?? '' },
		view: (avatar) =>
			AvatarRoot(h, avatar, { class: input.size }).children(
				AvatarImage(h, avatar, { alt: input.user.displayName }),
				AvatarFallback(h, avatar, { class: input.fallbackClass })?.children(initialsOf(input.user.displayName)),
			),
	})

const MetricLineTile = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly title: string
		readonly description: string
		readonly metricKey: MetricKey
		readonly data: MetricData | undefined
		readonly isLoading: boolean
	},
) => {
	const topUsers = (input.data?.users ?? []).map((user, index) => ({ ...user, color: lineColor(index) }))
	const weekStarts = input.data?.weekStarts ?? []
	const isEmpty = topUsers.length === 0

	// One row per week; each plotted user contributes a series keyed by userId.
	const chartData = weekStarts.map((week, i) =>
		Object.fromEntries([['week', week], ...topUsers.map((u) => [u.userId, u.values[i] ?? 0])]),
	)
	const config = Object.fromEntries(topUsers.map((u) => [u.userId, { label: u.displayName, color: u.color }]))

	return Card(h, { class: 'p-4' }).children(
		CardHeader(h).children(CardTitle(h).children(input.title), CardDescription(h).children(input.description)),
		CardContent(h).children(
			input.isLoading
				? ChartLoadingState(h)
				: isEmpty
					? ChartEmptyState(h)
					: [
							InteractiveLineChart(h, {
								key: `chart-${input.metricKey}`,
								props: {
									id: `active-users-${input.metricKey}`,
									data: chartData,
									xDataKey: 'week',
									yDataKeys: topUsers.map((u) => u.userId),
									config,
									showLegend: false,
									lineType: 'monotone',
									className: 'aspect-auto h-56 w-full',
								},
							}),
							h.div.class('mt-3 max-h-32 space-y-1 overflow-y-auto pr-1').children(
								...topUsers.map((u) =>
									h.div
										.key(u.userId)
										.class('flex items-center gap-2')
										.children(
											h.span
												.class('h-0.5 w-4 shrink-0 rounded-full')
												.style({ backgroundColor: u.color }),
											UserAvatar(h, {
												key: `legend-${input.metricKey}-${u.userId}`,
												user: u,
												size: 'h-5 w-5 shrink-0',
												fallbackClass: 'text-[10px]',
											}),
											h.span.class('truncate text-xs').children(u.displayName),
										),
								),
							),
						],
		),
	)
}

// Ranked roster beside the metric charts: every active user, busiest first, with their session and comment totals over the
// visible window. Rows open the admin users page.
const TopUsersTable = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly sessionsUsers: ReadonlyArray<HeatmapUser>
		readonly commentsUsers: ReadonlyArray<HeatmapUser>
		readonly weekStarts: ReadonlyArray<string>
		readonly isLoading: boolean
		readonly class?: string | undefined
		readonly onOpenUser: (userId: string) => Msg
	},
) => {
	const commentsByUser = new Map(input.commentsUsers.map((u) => [u.userId, u.total]))
	const period = formatWeekPeriod([...input.weekStarts])

	const ranked = input.sessionsUsers
		.map((u) => ({ user: u, sessions: u.total, comments: commentsByUser.get(u.userId) ?? 0 }))
		.filter((r) => r.sessions > 0 || r.comments > 0)

	return Card(h, { class: cn('p-4', input.class) }).children(
		CardHeader(h).children(
			CardTitle(h).children('Top Users'),
			CardDescription(h).children(`By sessions, ${period}`),
		),
		CardContent(h).children(
			input.isLoading
				? ChartLoadingState(h)
				: ranked.length === 0
					? ChartEmptyState(h)
					: h.div.class('max-h-[30rem] overflow-y-auto').children(
							Table(h).children(
								TableHeader(h).children(
									TableRow(h).children(
										TableHead(h).children('User'),
										TableHead(h, { class: 'text-right' }).children('Sessions'),
										TableHead(h, { class: 'text-right' }).children('Comments'),
									),
								),
								TableBody(h).children(
									...ranked.map(({ user, sessions, comments }) =>
										TableRow(h, { class: 'cursor-pointer hover:bg-accent/10' })
											.key(user.userId)
											.on('click', () => input.onOpenUser(user.userId))
											.children(
												TableCell(h).children(
													h.div.class('flex items-center gap-2').children(
														UserAvatar(h, {
															key: `table-${user.userId}`,
															user,
															size: 'h-6 w-6 shrink-0',
															fallbackClass: 'text-[10px]',
														}),
														h.span.class('truncate').children(user.displayName),
													),
												),
												TableCell(h, { class: 'text-right font-medium' }).children(
													String(sessions),
												),
												TableCell(h, { class: 'text-right' }).children(String(comments)),
											),
									),
								),
							),
						),
		),
	)
}
