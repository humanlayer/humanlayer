import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@humanlayer/ui/components/dialog.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { hasPhaseTip } from '@humanlayer/ui/components/phase-tip-banner'
import { PhaseTipContent, PhaseTipRoot } from '@humanlayer/ui/components/phase-tip-banner.ui'
import { SessionLabelBadge } from '@humanlayer/ui/components/session-label-badge.ui'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema, Stream } from 'effect'

import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

export const PhaseTipModalProps = Schema.Struct({
	open: Schema.Boolean,
	phase: Schema.String,
	class: Schema.optional(Schema.String),
})

export const PhaseTipModalEvents = UiSchema.TaggedEnum({
	// `onOpenChange(true)` and `onOpenChange(false)`: the dialog's own requests (Escape and the close button).
	RequestedOpen: {},
	RequestedClose: {},
	// `onClose`: "Got it" and the confirm shortcut.
	Dismissed: {},
	// `onDontShowPhase`.
	RequestedDontShowPhase: {},
	// `onNeverShowTips`.
	RequestedNeverShowTips: {},
})

const PhaseTipModalMessage = UiSchema.TaggedEnum({
	RequestedOpenPhaseTip: {},
	RequestedClosePhaseTip: {},
	ClickedGotIt: {},
	PressedConfirmShortcut: {},
	ClickedDontShowPhase: {},
	ClickedNeverShowTips: {},
})

const SCOPES = [HOTKEY_SCOPES.PHASE_TIP_MODAL]

const TABS = ['Artifacts', 'Minimap', 'Tips', 'Summary']

const confirmShortcut = () =>
	typeof navigator !== 'undefined' && navigator.platform.includes('Mac') ? '⌘+Enter' : 'Ctrl+Enter'

// The tip of an RPI workflow phase, in a dialog. It draws nothing for a phase without a tip.
// Draw it as `PhaseTipModal(h, { props: { open, phase, class? }, onEmit: { RequestedOpen, RequestedClose, Dismissed, RequestedDontShowPhase, RequestedNeverShowTips } })`.
// Outside press never closes it (the React `onPointerDownOutside` was prevented).
export const PhaseTipModal = Html.component({
	name: 'PhaseTipModal',
	props: PhaseTipModalProps,
	model: Schema.Struct({}),
	message: PhaseTipModalMessage,
	events: PhaseTipModalEvents,
}).make({
	init: () => ({}),
	update: {
		RequestedOpenPhaseTip: ($) => $.emit(PhaseTipModalEvents.RequestedOpen()),
		RequestedClosePhaseTip: ($) => $.emit(PhaseTipModalEvents.RequestedClose()),
		ClickedGotIt: ($) => $.emit(PhaseTipModalEvents.Dismissed()),
		PressedConfirmShortcut: ($) => $.emit(PhaseTipModalEvents.Dismissed()),
		ClickedDontShowPhase: ($) => $.emit(PhaseTipModalEvents.RequestedDontShowPhase()),
		ClickedNeverShowTips: ($) => $.emit(PhaseTipModalEvents.RequestedNeverShowTips()),
	},
	subscriptions: ({ props }) => [
		// The scope boundary sat inside `PhaseTipRoot`, so a phase without a tip never activated it.
		props.open &&
			hasPhaseTip(props.phase) &&
			Subscription.make(
				'scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.PHASE_TIP_MODAL,
					rootScopeDisabled: true,
					componentName: 'PhaseTipModal',
				}),
			),
		props.open &&
			Subscription.make(
				'confirm',
				hotkeyStream('mod+enter', {
					enableOnFormTags: true,
					scopes: SCOPES,
					preventDefault: true,
					stopPropagation: true,
				}).pipe(Stream.map(() => PhaseTipModalMessage.PressedConfirmShortcut())),
			),
	],
	view: (h) => {
		const { open, phase } = h.props
		const [root] = PhaseTipRoot(phase, [
			Dialog(h, {
				props: { open },
				onEmit: {
					RequestedOpen: () => PhaseTipModalMessage.RequestedOpenPhaseTip(),
					RequestedClose: ({ reason }) =>
						reason === 'outside-press' ? undefined : PhaseTipModalMessage.RequestedClosePhaseTip(),
				},
				view: (dialog) =>
					DialogContent(h, dialog, {
						class: cn('sm:max-w-2xl text-sm', h.props.class),
						children: [
							DialogHeader(h).children(
								DialogTitle(h, dialog, {
									class: 'flex items-center gap-2 text-sm font-medium',
								}).children(
									'Workflow Phase:',
									SessionLabelBadge(h, {
										label: { name: `rpi:${phase}`, title: phase },
										class: 'w-auto text-xs',
									}),
								),
							),
							h.div.class('max-h-[60vh] overflow-y-auto').children(PhaseTipContent(h, { phase })),
							h.div.class('flex justify-center mb-2').children(
								h.div
									.class(
										'flex flex-col items-center gap-1 border border-dashed border-border rounded-md p-3 w-fit',
									)
									.children(
										h.div
											.class(
												'bg-muted text-muted-foreground inline-flex h-8 w-fit items-center justify-center rounded-lg p-[3px]',
											)
											.children(
												TABS.map((tab) =>
													h.span
														.key(tab)
														.class(
															cn(
																'uppercase tracking-wider inline-flex h-[calc(100%-1px)] items-center justify-center rounded-md px-1.5 text-xs font-medium',
																tab === 'Tips'
																	? 'bg-background text-foreground shadow-sm'
																	: 'border border-transparent text-muted-foreground',
															),
														)
														.children(tab),
												),
											),
										h.p
											.class('text-xs text-muted-foreground')
											.children('You can view these tips in the right sidebar'),
									),
							),
							DialogFooter(h, { class: 'flex justify-end gap-2 sm:justify-end' }).children(
								Button(h, { variant: 'secondary', size: 'sm' })
									.on('click', PhaseTipModalMessage.ClickedDontShowPhase())
									.children("Don't show this tip again"),
								Button(h, { variant: 'secondary', size: 'sm' })
									.on('click', PhaseTipModalMessage.ClickedNeverShowTips())
									.children('Never show tips'),
								Button(h, { variant: 'default', size: 'sm' })
									.on('click', PhaseTipModalMessage.ClickedGotIt())
									.children(
										'Got it',
										KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children(confirmShortcut()),
									),
							),
						],
					}) ?? h.text(''),
			}),
		])
		return root ?? h.text('')
	},
})
