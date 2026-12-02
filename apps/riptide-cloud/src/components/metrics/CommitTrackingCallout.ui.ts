import type { View } from '@effect/ui'
import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Effect, Schema, Stream } from 'effect'
import { Lock } from 'lucide'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { hrefOf, navigate } from '@/effect-ui/router.ui'

const CommitTrackingCalloutMessage = UiSchema.TaggedEnum({
	ChangedAdminAccess: { canReachSettings: Schema.Boolean },
	ClickedTurnOn: {},
})

const OpenSettings = Command.make('cloud/metrics/OpenSettings', {}, () =>
	navigate({ to: '/settings' }).pipe(Effect.as(Component.noop)),
)

// A plain left click follows the link in the app; anything else is the browser's.
const isPlainLeftClick = (click: {
	readonly button: number
	readonly ctrl: boolean
	readonly meta: boolean
	readonly shift: boolean
	readonly alt: boolean
}) => click.button === 0 && !click.ctrl && !click.meta && !click.shift && !click.alt

// The lock callout over a commit-denominated chart. /settings refuses non-admins, so they get a sentence instead of the button.
// Draw it as `CommitTrackingCallout(h, { props: { title, description, recordedSpend? } })`.
export const CommitTrackingCallout = Html.component({
	name: 'CommitTrackingCallout',
	props: Schema.Struct({
		title: Schema.String,
		description: Schema.String,
		recordedSpend: Schema.optional(Schema.Struct({ usd: Schema.String, days: Schema.Number })),
	}),
	model: Schema.Struct({ canReachSettings: Schema.Boolean }),
	message: CommitTrackingCalloutMessage,
}).make({
	init: () => ({ canReachSettings: false }),
	update: {
		ChangedAdminAccess: ($, { canReachSettings }) => $.evolve({ canReachSettings }),
		ClickedTurnOn: ($) => $.run(OpenSettings.make({})),
	},
	subscriptions: () => [
		Subscription.make(
			'admin-access',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => auth.roles?.includes('admin') ?? false),
				Stream.changes,
				Stream.map((canReachSettings) => CommitTrackingCalloutMessage.ChangedAdminAccess({ canReachSettings })),
			),
		),
	],
	view: (h, model) => {
		const { title, description, recordedSpend } = h.props
		return h.div.class('flex flex-wrap items-start gap-4 border border-amber-500/35 bg-amber-500/5 p-4').children(
			Icon(h, 'Lock', Lock, { class: 'mt-0.5 size-4 shrink-0 text-amber-500' }),
			h.div
				.class('flex min-w-[20rem] flex-1 flex-col gap-1')
				.children(
					h.strong.class('font-medium text-sm').children(title),
					h.p.class('text-muted-foreground text-sm').children(description),
					recordedSpend
						? h.p
								.class('pt-1 text-muted-foreground text-xs')
								.children(
									h.span
										.class('font-medium text-foreground tabular-nums')
										.children(recordedSpend.usd),
									' of token spend over the last ',
									h.span
										.class('font-medium text-foreground tabular-nums')
										.children(String(recordedSpend.days)),
									' days is already recorded, and ready to divide.',
								)
						: undefined,
				),
			model.canReachSettings
				? Button(h, {
						size: 'sm',
						element: h.a
							.attr('href', hrefOf({ to: '/settings' }))
							.on(
								'click',
								(click) =>
									isPlainLeftClick(click) ? CommitTrackingCalloutMessage.ClickedTurnOn() : undefined,
								{
									preventDefault: true,
								},
							),
					}).children('Turn on commit tracking')
				: h.p
						.class('text-muted-foreground text-sm')
						.children('An admin can turn on commit tracking in settings.'),
		)
	},
})

// The faded stand-in for a chart the callout locks: `SampleChartPreview(h, { children: [chart] })`.
export const SampleChartPreview = <Msg, C extends View.Children<Msg>>(
	h: Html.H<Msg>,
	input: { readonly children: C },
) =>
	h.div
		.class('relative')
		.attr('aria-hidden', 'true')
		.children(
			h.span
				.class(
					'absolute top-2 right-3 z-10 border border-amber-500/40 bg-background/90 px-2 py-0.5 text-[10px] text-amber-500 uppercase tracking-widest',
				)
				.children('Sample data'),
			h.div.class('pointer-events-none select-none opacity-40 blur-[2.5px]').children(input.children),
			h.div.class(
				'pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent via-background/35 to-background/70',
			),
		)
