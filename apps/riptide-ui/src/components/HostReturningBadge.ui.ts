import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema } from 'effect'
import { Loader2 } from 'lucide'

const ReturningHostState = Schema.Literals(['starting', 'updating'])
type ReturningHostState = typeof ReturningHostState.Type

const BADGE_LABELS = new Map<ReturningHostState, string>([
	['starting', 'Host starting…'],
	['updating', 'Host updating…'],
])

const RUN_WHEN = new Map<ReturningHostState, string>([
	['starting', "Messages you send now run when it's online."],
	['updating', "Messages you send now run when it's back."],
])

export const HostReturningBadgeProps = Schema.Struct({
	hostName: Schema.optional(Schema.NullOr(Schema.String)),
	state: ReturningHostState,
	className: Schema.optional(Schema.String),
})

export const HostReturningBadge = Html.component({
	name: 'HostReturningBadge',
	props: HostReturningBadgeProps,
	model: Schema.Struct({}),
	message: Schema.Never,
	events: UiSchema.TaggedEnum({}),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const { hostName, state, className } = h.props
		return Tooltip(h, {
			props: {},
			view: (tooltip) =>
				TooltipSpanTrigger(
					tooltip,
					Badge(h, { variant: 'secondary', class: cn('font-mono text-xs gap-1', className) }),
				).children(
					Icon(h, 'Loader2', Loader2, { class: 'h-3 w-3 animate-spin' }),
					BADGE_LABELS.get(state),
					TooltipContent(h, tooltip, {
						class: 'font-mono text-xs',
						children: [
							h.p.children(
								hostName
									? `The daemon on "${hostName}" is ${state}.`
									: `The daemon for this session is ${state}.`,
							),
							h.p.class('text-muted-foreground mt-1').children(RUN_WHEN.get(state)),
						],
					}),
				),
		})
	},
})
