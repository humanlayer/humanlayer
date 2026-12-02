import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { Tooltip, TooltipContent, TooltipDivTrigger, TooltipSvgTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema, Stream } from 'effect'
import { ArrowRight, MessageCircleQuestion, TriangleAlert } from 'lucide'

import type { TaskHasNextStepResult } from '@/hooks/live-queries/useTaskHasNextStep.ui'
import { taskHasNextStepStream } from '@/hooks/live-queries/useTaskHasNextStep.ui'
import type { TaskStatuses } from '@/hooks/live-queries/useTaskStatuses.ui'
import { taskStatusesStream } from '@/hooks/live-queries/useTaskStatuses.ui'

export const TaskStatusIndicatorProps = Schema.Struct({ taskId: Schema.String })

const TaskStatusIndicatorMessage = UiSchema.TaggedEnum({
	ChangedStatuses: { statuses: opaque<TaskStatuses>() },
	ChangedNextStep: { nextStep: opaque<TaskHasNextStepResult>() },
})

const plural = (count: number) => (count !== 1 ? 's' : '')

// The tooltip's popup is a top-layer sibling of the trigger: an svg cannot hold it, so an icon and its popup share one
// `display: contents` element, the only root that holds both.
const IconIndicator = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly key: string
		readonly icon: Parameters<typeof Icon>[2]
		readonly name: string
		readonly class: string
		readonly text: string
	},
) =>
	Tooltip(h, {
		key: input.key,
		props: {},
		view: (tooltip) =>
			h.div
				.class('contents')
				.children(
					TooltipSvgTrigger(tooltip, Icon(h, input.name, input.icon, { class: input.class, strokeWidth: 2 })),
					TooltipContent(h, tooltip, { children: [h.div.class('font-mono text-xs').children(input.text)] }),
				),
	})

const GridIndicator = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly key: string
		readonly variant: 'ring' | 'snake'
		readonly speed?: number
		readonly class: string
		readonly text: string
	},
) =>
	Tooltip(h, {
		key: input.key,
		props: {},
		view: (tooltip) =>
			TooltipDivTrigger(
				tooltip,
				SyncGridAnimation(h, {
					variant: input.variant,
					synchronized: true,
					size: 'sm',
					speed: input.speed,
					class: input.class,
				}),
			).children(
				TooltipContent(h, tooltip, { children: [h.div.class('font-mono text-xs').children(input.text)] }),
			),
	})

// Priority order: needs_approval > failed > lost > running > waiting for workspace > pending > has_next_step
const indicatorOf = <Msg>(h: Html.H<Msg>, statuses: TaskStatuses, nextStep: TaskHasNextStepResult) => {
	const {
		needsApprovalCount,
		mostRecentSessionFailed,
		lostCount,
		runningCount,
		pendingCount,
		waitingForWorkspaceCount,
		interruptRequestedCount,
	} = statuses

	if (needsApprovalCount > 0) {
		return IconIndicator(h, {
			key: 'needs-approval',
			icon: MessageCircleQuestion,
			name: 'MessageCircleQuestion',
			class: 'w-4 h-4 text-[var(--terminal-warning)] animate-pulse-warning',
			text: `This task has ${needsApprovalCount} session${plural(needsApprovalCount)} that need${needsApprovalCount === 1 ? 's' : ''} approvals`,
		})
	}

	if (mostRecentSessionFailed) {
		return IconIndicator(h, {
			key: 'failed',
			icon: TriangleAlert,
			name: 'TriangleAlert',
			class: 'w-4 h-4 text-[var(--terminal-error)] animate-pulse-error',
			text: 'Session failed. Create a new session, resume the failed session, or archive it to dismiss.',
		})
	}

	if (lostCount > 0) {
		return IconIndicator(h, {
			key: 'lost',
			icon: TriangleAlert,
			name: 'TriangleAlert',
			class: 'w-4 h-4 text-[var(--terminal-warning)]',
			text: `This task has ${lostCount} session${plural(lostCount)} that may have stopped making progress`,
		})
	}

	if (runningCount > 0) {
		return GridIndicator(h, {
			key: 'running',
			variant: 'ring',
			class: 'text-[var(--terminal-success)]',
			text: `This task has ${runningCount} running session${plural(runningCount)}`,
		})
	}

	if (waitingForWorkspaceCount > 0) {
		return GridIndicator(h, {
			key: 'waiting-for-workspace',
			variant: 'snake',
			speed: 160,
			class: 'text-amber-600',
			text: `${waitingForWorkspaceCount} session${waitingForWorkspaceCount !== 1 ? 's are' : ' is'} waiting for workspace setup`,
		})
	}

	if (pendingCount > 0) {
		return GridIndicator(h, {
			key: 'pending',
			variant: 'snake',
			speed: 120,
			class: 'text-muted-foreground',
			text: `This task has ${pendingCount} session${plural(pendingCount)} preparing to launch`,
		})
	}

	if (interruptRequestedCount > 0) {
		return GridIndicator(h, {
			key: 'interrupt-requested',
			variant: 'ring',
			class: 'text-[var(--terminal-warning)]',
			text: `This task has ${interruptRequestedCount} session${plural(interruptRequestedCount)} with interrupt requested`,
		})
	}

	if (nextStep.hasNextStep) {
		return IconIndicator(h, {
			key: 'next-step',
			icon: ArrowRight,
			name: 'ArrowRight',
			class: 'w-4 h-4 text-[var(--terminal-success)] animate-pulse-success',
			text: 'This task has a suggested next step',
		})
	}

	// No matching sessions - render nothing
	return undefined
}

// Draw it as `TaskStatusIndicator(h, { props: { taskId } })`. Nothing shows until both live queries are ready.
export const TaskStatusIndicator = Html.component({
	name: 'TaskStatusIndicator',
	props: TaskStatusIndicatorProps,
	model: Schema.Struct({
		statuses: Schema.NullOr(opaque<TaskStatuses>()),
		nextStep: Schema.NullOr(opaque<TaskHasNextStepResult>()),
	}),
	message: TaskStatusIndicatorMessage,
}).make({
	init: () => ({ statuses: null, nextStep: null }),
	update: {
		ChangedStatuses: ($, { statuses }) => $.evolve({ statuses }),
		ChangedNextStep: ($, { nextStep }) => $.evolve({ nextStep }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('task-statuses', [props.taskId], ([taskId]) =>
			taskStatusesStream(taskId).pipe(
				Stream.map((statuses) => TaskStatusIndicatorMessage.ChangedStatuses({ statuses })),
			),
		),
		Subscription.make('task-next-step', [props.taskId], ([taskId]) =>
			taskHasNextStepStream(taskId).pipe(
				Stream.map((nextStep) => TaskStatusIndicatorMessage.ChangedNextStep({ nextStep })),
			),
		),
	],
	view: (h, model) => {
		const { statuses, nextStep } = model
		if (statuses === null || nextStep === null || !(statuses.isReady && nextStep.isReady)) {
			return h.text('')
		}
		return indicatorOf(h, statuses, nextStep) ?? h.text('')
	},
})
