import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Schema } from 'effect'
import { ChevronDown } from 'lucide'

export const PendingApprovalIndicatorProps = Schema.Struct({
	/** Number of events waiting for approval. */
	pendingCount: Schema.Number,
	/** True while the session status is 'needs_approval'. */
	needsApproval: Schema.Boolean,
	/** True while the oldest pending approval is inside the scroll container's viewport. */
	oldestInViewport: Schema.Boolean,
})

export const PendingApprovalIndicatorEvents = UiSchema.TaggedEnum({ Clicked: {} })

const PendingApprovalIndicatorMessage = UiSchema.TaggedEnum({ ClickedIndicator: {} })

/**
 * Floating indicator bar that appears when pending approvals are out of view.
 *
 * Visibility comes from the session's next-step state, so the indicator and the A/D hotkey state machine share one
 * source of truth. Place it inside a relatively-positioned container (e.g., the Card that wraps the ConversationStream).
 */
export const PendingApprovalIndicator = Html.component({
	name: 'PendingApprovalIndicator',
	props: PendingApprovalIndicatorProps,
	model: Schema.Struct({}),
	message: PendingApprovalIndicatorMessage,
	events: PendingApprovalIndicatorEvents,
}).make({
	init: () => ({}),
	update: {
		ClickedIndicator: ($) => $.emit(PendingApprovalIndicatorEvents.Clicked()),
	},
	view: (h) => {
		const { pendingCount, needsApproval, oldestInViewport } = h.props
		const visible = pendingCount > 0 && needsApproval && !oldestInViewport
		return h.div
			.class(
				`absolute bottom-0 left-0 right-0 p-2 cursor-pointer transition-[opacity,transform] duration-300 ease-in-out z-10 ${
					visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-full pointer-events-none'
				}`,
			)
			.on('click', PendingApprovalIndicatorMessage.ClickedIndicator())
			.children(
				h.div
					.class(
						'flex items-center justify-center gap-1 font-mono text-xs uppercase tracking-wider text-muted-foreground bg-background/90 border-t border-border/50 py-1 shadow-sm hover:bg-background transition-colors',
					)
					.children(
						h.span.children(pendingCount > 1 ? `${pendingCount} Pending Approvals` : 'Pending Approval'),
						Icon(h, 'ChevronDown', ChevronDown, { class: 'w-3 h-3 animate-bounce will-change-transform' }),
					),
			)
	},
})
