import { Command, Component, UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Popover, PopoverContent, PopoverSpanTrigger } from '@humanlayer/ui/components/popover.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Effect, Schema } from 'effect'
import { Copy } from 'lucide'
import { toast } from 'sonner'

import { HostUpdateConfirmDialog } from './HostUpdateConfirmDialog.ui'

export const HostUpdateControlProps = Schema.Struct({
	updateState: Schema.Literals(['unknown', 'current', 'outdated', 'requested', 'installing', 'failed']),
	updatable: Schema.Boolean,
	targetDaemonVersion: Schema.NullOr(Schema.String),
	updateError: Schema.NullOr(Schema.String),
	installCommand: Schema.String,
	isRequesting: Schema.Boolean,
	activeSessionCount: Schema.Number,
	oldSelfUpdater: Schema.Boolean,
})

// The React `onRequestUpdate`.
export const HostUpdateControlEvents = UiSchema.TaggedEnum({ RequestedUpdate: {} })

export const HostUpdateControlMessage = UiSchema.TaggedEnum({
	ClickedUpdate: {},
	ClickedCopyInstallCommand: {},
	RequestedCloseConfirmDialog: {},
	ConfirmedUpdate: {},
})

// `useCopyToClipboard` then the toast: the toast shows whether or not the clipboard accepted the text.
const CopyInstallCommand = Command.make(
	'app/settings/CopyInstallCommand',
	{ args: { text: Schema.String } },
	({ text }) =>
		Effect.promise(() => navigator.clipboard.writeText(text).catch(() => undefined)).pipe(
			Effect.tap(() => Effect.sync(() => toast.success('Copied to clipboard'))),
			Effect.as(Component.noop),
		),
)

const HostUpdateControlDef = Html.component({
	name: 'HostUpdateControl',
	props: HostUpdateControlProps,
	// `triggerId`: the kit places a popover against a trigger that has an id, and a retagged span gets none of its own.
	model: Schema.Struct({ confirmOpen: Schema.Boolean, triggerId: Schema.String }),
	message: HostUpdateControlMessage,
	events: HostUpdateControlEvents,
	restore: false,
})

const requestUpdate = HostUpdateControlDef.update(($) =>
	$.props.activeSessionCount > 0 || $.props.oldSelfUpdater
		? $.evolve({ confirmOpen: true })
		: $.emit(HostUpdateControlEvents.RequestedUpdate()),
)

// The daemon-update control of a host row: nothing, "Updating…", "Update failed" with a retry, an update button, or an
// "Outdated" badge that explains a manual install. It draws nothing (an empty text) when the host is not outdated.
// `HostUpdateControl(h, { props: { updateState, updatable, targetDaemonVersion, updateError, installCommand, isRequesting, activeSessionCount, oldSelfUpdater }, onEmit: { RequestedUpdate: () => msg } })`.
export const HostUpdateControl = HostUpdateControlDef.make({
	init: () => ({ confirmOpen: false, triggerId: `host-update-${crypto.randomUUID()}` }),
	update: {
		ClickedUpdate: requestUpdate,
		ClickedCopyInstallCommand: ($) => $.run(CopyInstallCommand.make({ text: $.props.installCommand })),
		RequestedCloseConfirmDialog: ($) => $.evolve({ confirmOpen: false }),
		ConfirmedUpdate: ($) => $.emit(HostUpdateControlEvents.RequestedUpdate()),
	},
	view: (h, model) => {
		const {
			updateState,
			updatable,
			targetDaemonVersion,
			updateError,
			installCommand,
			isRequesting,
			activeSessionCount,
			oldSelfUpdater,
		} = h.props

		const confirmDialog = targetDaemonVersion
			? HostUpdateConfirmDialog(h, {
					props: { open: model.confirmOpen, targetDaemonVersion, activeSessionCount, oldSelfUpdater },
					onEmit: {
						RequestedClose: () => HostUpdateControlMessage.RequestedCloseConfirmDialog(),
						Confirmed: () => HostUpdateControlMessage.ConfirmedUpdate(),
					},
				})
			: undefined

		if (updateState === 'requested' || updateState === 'installing') {
			return h.span.class('text-xs text-muted-foreground').children('Updating…')
		}

		if (updateState === 'failed') {
			return Tooltip(h, {
				props: {},
				view: (tooltip) =>
					h.div.class('flex items-center gap-2').children(
						TooltipSpanTrigger(tooltip, h.span.class('text-xs font-medium text-red-600')).children(
							'Update failed',
							TooltipContent(h, tooltip, {
								class: 'max-w-xs break-words',
								children: [updateError ?? 'The daemon gave no reason.'],
							}),
						),
						updatable && targetDaemonVersion
							? Button(h, { variant: 'outline', size: 'sm', class: 'h-7' })
									.disabled(isRequesting)
									.on('click', HostUpdateControlMessage.ClickedUpdate())
									.children('Retry')
							: undefined,
						confirmDialog,
					),
			})
		}

		if (updateState !== 'outdated') {
			return View.text('')
		}

		if (updatable && targetDaemonVersion) {
			// React returned a fragment of the button and the dialog; the dialog is a top-layer popup, so this wrapper only encloses both.
			return h.div
				.class('contents')
				.children(
					Button(h, { variant: 'outline', size: 'sm', class: 'h-7' })
						.disabled(isRequesting)
						.on('click', HostUpdateControlMessage.ClickedUpdate())
						.children(`Update to ${targetDaemonVersion}`),
					confirmDialog,
				)
		}

		return Popover(h, {
			props: { align: 'end', sideOffset: 4 },
			view: (popover) =>
				h.div.class('contents').children(
					PopoverContent(h, popover, {
						class: 'w-80 space-y-2',
						children: [
							h.p
								.class('text-xs text-muted-foreground')
								.children(
									'The app cannot update this daemon. Run the install command on the host, then start the daemon again.',
								),
							h.div.class('bg-muted/50 rounded-md p-2 font-mono text-xs break-all relative').children(
								installCommand,
								Button(h, { variant: 'ghost', size: 'icon', class: 'absolute top-1 right-1 h-6 w-6' })
									.attr('aria-label', 'Copy install command')
									.on('click', HostUpdateControlMessage.ClickedCopyInstallCommand())
									.children(Icon(h, 'Copy', Copy, { class: 'h-3 w-3' })),
							),
						],
					}),
					PopoverSpanTrigger(
						popover,
						Badge(h, { variant: 'outline', class: 'cursor-pointer' }).attr('id', model.triggerId),
					).children('Outdated'),
				),
		})
	},
})
