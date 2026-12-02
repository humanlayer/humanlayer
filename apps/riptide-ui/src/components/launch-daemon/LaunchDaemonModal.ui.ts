import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@humanlayer/ui/components/dialog.ui'
import { ScrollArea } from '@humanlayer/ui/components/scroll-area.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import type { LaunchDaemonState } from '@/hooks/use-launch-daemon.ui'

const STATUS_LABELS: Record<LaunchDaemonState['status'], string> = {
	idle: 'Idle',
	starting: 'Starting daemon',
	'waiting-for-host': 'Waiting for host',
	success: 'Daemon online',
	error: 'Launch failed',
}

export const LaunchDaemonModalProps = Schema.Struct({
	open: Schema.Boolean,
	state: opaque<LaunchDaemonState>(),
	canLaunch: Schema.Boolean,
	isRunning: Schema.Boolean,
})

export const LaunchDaemonModalEvents = UiSchema.TaggedEnum({
	ChangedOpen: { open: Schema.Boolean },
	Launched: {},
	Reset: {},
})

const LaunchDaemonModalMessage = UiSchema.TaggedEnum({
	RequestedOpenModal: {},
	RequestedCloseModal: {},
	ClickedLaunch: {},
	ClickedReset: {},
})

export const LaunchDaemonModal = Html.component({
	name: 'LaunchDaemonModal',
	props: LaunchDaemonModalProps,
	model: Schema.Struct({}),
	message: LaunchDaemonModalMessage,
	events: LaunchDaemonModalEvents,
}).make({
	init: () => ({}),
	update: {
		RequestedOpenModal: ($) => $.emit(LaunchDaemonModalEvents.ChangedOpen({ open: true })),
		RequestedCloseModal: ($) => $.emit(LaunchDaemonModalEvents.ChangedOpen({ open: false })),
		ClickedLaunch: ($) => $.emit(LaunchDaemonModalEvents.Launched()),
		ClickedReset: ($) => $.emit(LaunchDaemonModalEvents.Reset()),
	},
	view: (h) => {
		const { open, state, canLaunch, isRunning } = h.props
		const outputText = state.outputLines.join('\n')
		const launchLabel = state.status === 'idle' ? 'Launch daemon' : 'Relaunch daemon'
		const launchDisabled = !canLaunch || isRunning
		const isError = state.status === 'error'

		return Dialog(h, {
			props: { open },
			onEmit: {
				RequestedOpen: () => LaunchDaemonModalMessage.RequestedOpenModal(),
				RequestedClose: () => LaunchDaemonModalMessage.RequestedCloseModal(),
			},
			// The closed dialog draws nothing, so the wrapper adds no box.
			view: (dialog) =>
				h.div.class('contents').children(
					DialogContent(h, dialog, {
						class: 'w-[90vw] max-w-[90vw] h-[85vh] p-0 sm:max-w-[90vw] flex flex-col overflow-hidden',
						children: [
							DialogHeader(h, { class: 'px-4 py-3 border-b' }).children(
								DialogTitle(h, dialog).children('Launch Local Daemon'),
							),
							h.div.class('px-4 py-3 border-b flex items-center justify-between gap-3').children(
								Badge(h, { variant: isError ? 'destructive' : 'outline' }).children(
									STATUS_LABELS[state.status],
								),
								h.div.class('flex items-center gap-2').children(
									state.status !== 'idle' &&
										Button(h, { type: 'button', variant: 'ghost', size: 'sm' })
											.disabled(isRunning)
											.on('click', () => LaunchDaemonModalMessage.ClickedReset())
											.children('Reset'),
									Button(h, { type: 'button' })
										.disabled(launchDisabled)
										.on('click', () => LaunchDaemonModalMessage.ClickedLaunch())
										.children(launchLabel),
								),
							),
							h.div.class('flex-1 overflow-hidden').children(
								ScrollArea(h, {
									key: 'launch-daemon-output',
									class: 'h-full',
									children: [
										h.pre
											.class('font-mono text-xs whitespace-pre-wrap break-words px-4 py-3')
											.children(outputText || 'No daemon launch output yet.'),
									],
								}),
							),
							state.errorMessage &&
								h.div
									.class('px-4 py-3 border-t text-destructive font-mono text-xs')
									.children(state.errorMessage),
						],
					}),
				),
		})
	},
})
