import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ResolvedTaskWorkflowType } from '@humanlayer/schemas/effect/taskconfiguration'
import { Button } from '@humanlayer/ui/components/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip'
import { cn } from '@humanlayer/ui/lib/utils'
import { Icon } from '@humanlayer/ui/runtime/icon'
import { opaque } from '@humanlayer/ui/runtime/opaque'
import { Schema, Stream } from 'effect'
import { SkipForward } from 'lucide'

import { hotkeyStream } from '@/app/hotkeys'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { hotkeysCatalog } from '@/hotkeysCatalog'

// The form's `autoAdvance` and `workflowType` values come in as props, and a change goes out as an event.
export const LauncherAutoAdvanceControlProps = Schema.Struct({
	autoAdvance: Schema.Boolean,
	workflowType: opaque<ResolvedTaskWorkflowType>(),
	disabled: Schema.optional(Schema.Boolean),
})

export const LauncherAutoAdvanceControlMessage = UiSchema.TaggedEnum({
	ClickedToggle: {},
	BlurredToggle: {},
	PressedAutoAdvanceHotkey: {},
})

export const LauncherAutoAdvanceControlEvents = UiSchema.TaggedEnum({
	Toggled: { next: Schema.Boolean },
	Blurred: {},
})

const effectLabelOf = (workflowType: ResolvedTaskWorkflowType) => {
	if (workflowType === 'outline_only') {
		return 'design'
	}
	return workflowType === 'prd_tdd' ? 'PRD' : 'pull request'
}

export const LauncherAutoAdvanceControl = Html.component({
	name: 'LauncherAutoAdvanceControl',
	props: LauncherAutoAdvanceControlProps,
	model: Schema.Struct({}),
	message: LauncherAutoAdvanceControlMessage,
	events: LauncherAutoAdvanceControlEvents,
}).make({
	init: () => ({}),
	update: {
		ClickedToggle: ($) => $.emit(LauncherAutoAdvanceControlEvents.Toggled({ next: !$.props.autoAdvance })),
		BlurredToggle: ($) => $.emit(LauncherAutoAdvanceControlEvents.Blurred()),
		PressedAutoAdvanceHotkey: ($) =>
			$.props.disabled === true
				? $.model
				: $.emit(LauncherAutoAdvanceControlEvents.Toggled({ next: !$.props.autoAdvance })),
	},
	subscriptions: () => [
		Subscription.make(
			'auto-advance-hotkey',
			hotkeyStream(hotkeysCatalog.sessionDetail.shortcuts.autoAdvance.reactHotkeys, {
				enableOnFormTags: true,
				enableOnContentEditable: true,
				scopes: [HOTKEY_SCOPES.TASK_NEW],
				preventDefault: true,
				stopPropagation: true,
			}).pipe(Stream.map(() => LauncherAutoAdvanceControlMessage.PressedAutoAdvanceHotkey())),
		),
	],
	view: (h) => {
		const { autoAdvance, workflowType } = h.props
		const disabled = h.props.disabled ?? false
		const effectLabel = effectLabelOf(workflowType)
		const label = `${autoAdvance ? 'Disable' : 'Enable'} auto advance to ${effectLabel}`

		return Tooltip(h, {
			props: {},
			view: (tooltip) =>
				TooltipTrigger(
					tooltip,
					Button(h, {
						type: 'button',
						variant: 'ghost',
						size: 'icon',
						class: cn(
							'size-7 border',
							autoAdvance
								? 'border-[var(--terminal-success)] bg-[var(--terminal-success)]/15 text-[var(--terminal-success)] hover:bg-[var(--terminal-success)]/25'
								: 'border-border bg-transparent text-muted-foreground hover:bg-accent hover:text-accent-foreground',
						),
					})
						.disabled(disabled)
						.attrs({ 'aria-label': label, 'aria-pressed': String(autoAdvance) })
						.on('click', LauncherAutoAdvanceControlMessage.ClickedToggle())
						.on('blur', LauncherAutoAdvanceControlMessage.BlurredToggle()),
				).children(
					Icon(h, 'SkipForward', SkipForward, { class: 'size-3.5 fill-current' }),
					TooltipContent(h, tooltip, {
						children: [
							h.p.children(
								workflowType === 'freeform'
									? 'automatically create a PR once implementation is finished'
									: `${autoAdvance ? 'Auto advance' : 'Do not auto advance'} to ${effectLabel} when finished`,
							),
						],
					}),
				),
		})
	},
})
