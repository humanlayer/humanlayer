import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Schema } from 'effect'
import { ChevronsRight, ShieldOff, SkipForward } from 'lucide'

import { MobileInput } from '../MobileInput.ui'
import { MobileWorkspaceSetupSummary } from '../MobileWorkspaceSetupSummary.ui'
import { type MobileInputCaseName, mobileInputCase } from './mobile-pure.pair.config'

const DemoMessage = UiSchema.TaggedEnum({ Interacted: {} })

const ICONS = {
	shield: ['ShieldOff', ShieldOff],
	chevrons: ['ChevronsRight', ChevronsRight],
	skip: ['SkipForward', SkipForward],
} as const

export const MobileInputPairDemo = Html.component({
	name: 'MobileInputPairDemo',
	props: Schema.Struct({
		name: Schema.Literals([
			'empty',
			'typed',
			'pills',
			'queue',
			'queueEmpty',
			'deny',
			'attachments',
			'controls',
			'actionButtons',
			'disabled',
		]),
	}),
	model: Schema.Struct({}),
	message: DemoMessage,
}).make({
	init: () => ({}),
	update: { Interacted: ($) => $.model },
	view: (h) => {
		const config = mobileInputCase(h.props.name satisfies MobileInputCaseName)
		const interacted = () => DemoMessage.Interacted()
		return h.div.class('flex h-dvh flex-col bg-background').children(
			h.div.class('flex-1'),
			MobileInput(h, {
				value: config.value,
				onChange: interacted,
				onSend: interacted,
				statusLabel: config.statusLabel,
				statusTone: config.statusTone,
				submitMode: config.submitMode,
				disabled: config.disabled,
				submitDisabled: config.submitDisabled,
				modelLabel: config.modelLabel,
				onModelClick: config.modelLabel === undefined ? undefined : interacted,
				showEffort: config.showEffort,
				effortLabel: config.effortLabel,
				onEffortClick: config.showEffort ? interacted : undefined,
				showFastMode: config.showFastMode,
				fastModeEnabled: config.fastModeEnabled,
				fastModeDisabled: config.fastModeDisabled,
				onFastModeToggle: config.showFastMode ? interacted : undefined,
				contextCounter:
					config.counter === undefined ? undefined : h.span.class('text-xs').children(config.counter),
				infoRow:
					config.infoRow === undefined
						? undefined
						: h.span
								.class('font-mono text-xs uppercase tracking-wider text-[var(--terminal-error)]')
								.children(config.infoRow),
				controls: config.controls?.map((control) => {
					const [name, node] = ICONS[control.icon]
					return {
						id: control.id,
						label: control.label,
						icon: Icon(h, name, node, { class: 'h-4 w-4' }),
						active: control.active,
						tone: control.tone,
						onClick: interacted,
					}
				}),
				actionButtons: config.actionLabels?.map((label) =>
					h.button.key(label).attr('type', 'button').class('border px-2 text-xs').children(label),
				),
				attachments: config.attachments,
				onRemoveAttachment: config.attachments === undefined ? undefined : interacted,
				pendingUploadCount: config.pendingUploadCount,
				onInterrupt: config.withInterrupt ? interacted : undefined,
				interruptDisabled: config.interruptDisabled,
				denyMode: config.denyMode,
				onCancelDeny: config.denyMode ? interacted : undefined,
				commentsCount: config.commentsCount,
				onSendComments: config.commentsCount === undefined ? undefined : interacted,
			}),
		)
	},
})

export const MobileWorkspaceSetupSummaryPairDemo = Html.component({
	name: 'MobileWorkspaceSetupSummaryPairDemo',
	props: Schema.Struct({
		state: Schema.Literals(['queued', 'running', 'failed', 'ready', 'waiting']),
		stage: Schema.optional(Schema.String),
		message: Schema.optional(Schema.String),
		hostName: Schema.optional(Schema.NullOr(Schema.String)),
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		MobileWorkspaceSetupSummary(h, {
			state: h.props.state,
			// SAFETY: the demo's stage strings are WorkspaceSetupStage literals.
			stage: h.props.stage as Parameters<typeof MobileWorkspaceSetupSummary>[1]['stage'],
			message: h.props.message,
			hostName: h.props.hostName,
		}),
})
