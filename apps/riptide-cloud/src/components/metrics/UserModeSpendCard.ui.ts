import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Schema, Stream } from 'effect'

import { memberFor, type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'

import { formatUsdCompact } from './kpis'
import { MetricCardShell } from './MetricCardShell.ui'
import type { MetricsRange } from './range'
import { StackedShareBars } from './StackedShareBars.ui'
import { MODE_ORDER, modeColorVar, modeDisplayName, modeSeriesKey } from './stageAttribution'
import { buildCrossTab, type CrossTabSeries, seriesCovering } from './userCrossTab'
import { userModeSpendStream } from './useUserCrossTab.ui'

/**
 * Modes in canonical ceremony order (most structured first), with the ranked
 * mode card's fixed colours. Built from the vocabulary, not the data, for the
 * same reason as the stage card: the bands have to line up across people. A
 * mode outside it is appended at draw time — see the card body.
 */
export const CANONICAL_MODE_SERIES: CrossTabSeries[] = MODE_ORDER.map((mode) => ({
	key: modeSeriesKey(mode),
	label: modeDisplayName(mode),
	color: modeColorVar(mode),
}))

type UserModeSpendData = RiptideApiOutputs['metrics']['userModeSpend']

export const UserModeSpendCardProps = Schema.Struct({
	class: Schema.optional(Schema.String),
	range: opaque<MetricsRange>(),
})

const UserModeSpendCardMessage = UiSchema.TaggedEnum({
	ChangedQuery: { result: opaque<QueryObserverResult<UserModeSpendData>>() },
	ChangedMembers: { members: opaque<OrgMembersState>() },
})

// Which kind of workflow each person runs: the cross-tab beneath the mode ranking, one stacked bar per person.
// `UserModeSpendCard(h, { props: { range, class? } })`. Draw at most one per view, or give it a `key`.
export const UserModeSpendCard = Html.component({
	name: 'UserModeSpendCard',
	props: UserModeSpendCardProps,
	model: Schema.Struct({
		result: Schema.NullOr(opaque<QueryObserverResult<UserModeSpendData>>()),
		members: Schema.NullOr(opaque<OrgMembersState>()),
	}),
	message: UserModeSpendCardMessage,
}).make({
	init: () => ({ result: null, members: null }),
	update: {
		ChangedQuery: ($, { result }) => $.evolve({ result }),
		ChangedMembers: ($, { members }) => $.evolve({ members }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('UserModeSpendCard.query', [props.range.from, props.range.to, props.range.bucket], () =>
			userModeSpendStream(props.range).pipe(
				Stream.map((result) => UserModeSpendCardMessage.ChangedQuery({ result })),
			),
		),
		Subscription.make(
			'UserModeSpendCard.members',
			orgMembersStream().pipe(Stream.map((members) => UserModeSpendCardMessage.ChangedMembers({ members }))),
		),
	],
	view: (h, model) => {
		const data = model.result?.data
		// Names come from a separate query, so its loading state folds into this card's: rows would paint raw ids first.
		const loading =
			model.result === null || model.result.isLoading || model.members === null || model.members.isLoading
		const { members } = model
		const nameFor = (userId: string) => (members ? memberFor(members, userId)?.displayName : undefined)

		const cells = data?.data ?? []
		// Modes are an open vocabulary: an unknown workflow type is covered too, or its dollars would be re-based.
		const series = seriesCovering(
			CANONICAL_MODE_SERIES,
			cells.map((cell) => ({
				key: modeSeriesKey(cell.mode),
				label: modeDisplayName(cell.mode),
				color: modeColorVar(cell.mode),
			})),
			[],
		)
		const crossTab = buildCrossTab(
			cells.map((cell) => ({
				userId: cell.userId,
				bucket: modeSeriesKey(cell.mode),
				costUsd: cell.costUsd,
			})),
			series,
			nameFor,
		)

		return MetricCardShell(h, {
			class: h.props.class,
			title: 'Spend by person · mode',
			question: 'Which kind of workflow does each person run?',
			captionSuffix: crossTab.grandTotal > 0 ? ` · ${formatUsdCompact(crossTab.grandTotal)} total` : undefined,
			startDate: data?.startDate,
			endDate: data?.endDate,
			sentryComponent: 'UserModeSpendCard',
			error: model.result?.error,
			isLoading: loading,
			isEmpty: !loading && crossTab.rows.length === 0,
			infoNotes: [
				'One bar per person, ordered by their total spend. Each bar is that person’s own mix, so it always fills the width — a light user and a heavy user can be compared directly.',
				'Because bars are shares of the person, they do NOT say who spends most. The ranking above answers that; this answers what each person spends it on.',
				'Rows are in the same order as the stage card beside this one, so the two can be read across without re-finding anyone.',
				'Mode is the stored workflow type on the task, so this is measured, not inferred. Spend on sessions without a task counts as freeform.',
				'A segment under 0.5% of a bar is too small to see or hover, so it is left out of the drawing. Its dollars still count in the row total.',
				'Someone who has left the organization shows as their raw user id rather than dropping out of the total.',
			],
			children: StackedShareBars(h, { crossTab, bucketNoun: 'Mode' }),
		})
	},
})
