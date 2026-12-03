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
import {
	NO_STAGE_KEY,
	NO_STAGE_LABEL,
	STAGE_ORDER,
	stageColorVar,
	stageDisplayName,
	stageSeriesKey,
} from './stageAttribution'
import { buildCrossTab, type CrossTabSeries, seriesCovering } from './userCrossTab'
import { userStageSpendStream } from './useUserCrossTab.ui'

/**
 * Series in WORKFLOW PROGRESSION order, no-stage last, with the same fixed
 * colours the ranked stage card uses. Built from the canonical vocabulary
 * rather than from the data, so a segment keeps its position and its colour
 * whichever stages happen to have spend in the current range — the whole point
 * of a stacked bar is that the bands line up between one person and the next.
 */
export const CANONICAL_STAGE_SERIES: CrossTabSeries[] = STAGE_ORDER.map((stage) => ({
	key: stageSeriesKey(stage),
	label: stageDisplayName(stage),
	color: stageColorVar(stage),
}))

/** Always last, after any legacy label — same rank the ranked card gives it. */
export const NO_STAGE_SERIES: CrossTabSeries[] = [
	{ key: stageSeriesKey(NO_STAGE_KEY), label: NO_STAGE_LABEL, color: stageColorVar(NO_STAGE_KEY) },
]

type UserStageSpendData = RiptideApiOutputs['metrics']['userStageSpend']

export const UserStageSpendCardProps = Schema.Struct({
	class: Schema.optional(Schema.String),
	range: opaque<MetricsRange>(),
})

const UserStageSpendCardMessage = UiSchema.TaggedEnum({
	ChangedQuery: { result: opaque<QueryObserverResult<UserStageSpendData>>() },
	ChangedMembers: { members: opaque<OrgMembersState>() },
})

// Which part of the workflow each person spends on: the cross-tab beneath the stage ranking, one stacked bar per person.
// `UserStageSpendCard(h, { props: { range, class? } })`. Draw at most one per view, or give it a `key`.
export const UserStageSpendCard = Html.component({
	name: 'UserStageSpendCard',
	props: UserStageSpendCardProps,
	model: Schema.Struct({
		result: Schema.NullOr(opaque<QueryObserverResult<UserStageSpendData>>()),
		members: Schema.NullOr(opaque<OrgMembersState>()),
	}),
	message: UserStageSpendCardMessage,
}).make({
	init: () => ({ result: null, members: null }),
	update: {
		ChangedQuery: ($, { result }) => $.evolve({ result }),
		ChangedMembers: ($, { members }) => $.evolve({ members }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('UserStageSpendCard.query', [props.range.from, props.range.to, props.range.bucket], () =>
			userStageSpendStream(props.range).pipe(
				Stream.map((result) => UserStageSpendCardMessage.ChangedQuery({ result })),
			),
		),
		Subscription.make(
			'UserStageSpendCard.members',
			orgMembersStream().pipe(Stream.map((members) => UserStageSpendCardMessage.ChangedMembers({ members }))),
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
		// A stage outside the vocabulary gets its own muted segment instead of having its dollars re-based.
		const series = seriesCovering(
			CANONICAL_STAGE_SERIES,
			cells.map((cell) => ({
				key: stageSeriesKey(cell.stage),
				label: stageDisplayName(cell.stage),
				color: stageColorVar(cell.stage),
			})),
			NO_STAGE_SERIES,
		)
		const crossTab = buildCrossTab(
			cells.map((cell) => ({
				userId: cell.userId,
				bucket: stageSeriesKey(cell.stage),
				costUsd: cell.costUsd,
			})),
			series,
			nameFor,
		)

		return MetricCardShell(h, {
			class: h.props.class,
			title: 'Spend by person · stage',
			question: 'Which part of the workflow does each person spend on?',
			captionSuffix: crossTab.grandTotal > 0 ? ` · ${formatUsdCompact(crossTab.grandTotal)} total` : undefined,
			startDate: data?.startDate,
			endDate: data?.endDate,
			sentryComponent: 'UserStageSpendCard',
			error: model.result?.error,
			isLoading: loading,
			isEmpty: !loading && crossTab.rows.length === 0,
			infoNotes: [
				'One bar per person, ordered by their total spend. Each bar is that person’s own mix, so it always fills the width — a light user and a heavy user can be compared directly.',
				'Because bars are shares of the person, they do NOT say who spends most. The ranking above answers that; this answers what each person spends it on.',
				'Segments follow workflow progression and keep the colours of the card above, so a stage is the same colour in both and stays that colour when the range changes.',
				`"${NO_STAGE_LABEL}" is spend on sessions that never invoked an RPI skill.`,
				'A segment under 0.5% of a bar is too small to see or hover, so it is left out of the drawing. Its dollars still count in the row total.',
				'Someone who has left the organization shows as their raw user id rather than dropping out of the total.',
			],
			children: StackedShareBars(h, { crossTab, bucketNoun: 'Stage' }),
		})
	},
})
