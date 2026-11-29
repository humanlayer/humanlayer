import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import {
	retryStoppingLocalDaemon,
	turnOffLocalDaemon,
	turnOnLocalDaemon,
	useLocalDaemonPolicyStore,
} from '@/hooks/stores/localDaemonPolicyStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

import { LocalDaemonStopDialog } from './LocalDaemonStopDialog.ui'

const StopStatus = Schema.Literals(['idle', 'stopping', 'failed'])

const LocalDaemonSettingMessage = UiSchema.TaggedEnum({
	ChangedEnabled: { enabled: Schema.Boolean },
	ChangedStopStatus: { stopStatus: StopStatus },
	ToggledLocalDaemon: { checked: Schema.Boolean },
	ClickedRetry: {},
	RequestedCloseStopDialog: {},
})

const TurnOnLocalDaemon = Command.make('app/settings/TurnOnLocalDaemon', {}, () =>
	Effect.promise(() => turnOnLocalDaemon()).pipe(Effect.as(Component.noop)),
)

const RetryStoppingLocalDaemon = Command.make('app/settings/RetryStoppingLocalDaemon', {}, () =>
	Effect.promise(() => retryStoppingLocalDaemon()).pipe(Effect.as(Component.noop)),
)

// The dialog closes when the stop attempt ends: the policy store leaves 'stopping' once the attempt settles.
const confirmStop = () => turnOffLocalDaemon()

const LocalDaemonSettingDef = Html.component({
	name: 'LocalDaemonSetting',
	model: Schema.Struct({ enabled: Schema.Boolean, stopStatus: StopStatus, confirmOpen: Schema.Boolean }),
	message: LocalDaemonSettingMessage,
})

// Desktop-only control for the daemon this app runs on this device. `LocalDaemonSetting(h, { props: {} })`.
export const LocalDaemonSetting = LocalDaemonSettingDef.make({
	init: ($) =>
		$.set({
			enabled: useSettingsStore.getState().localDaemonEnabled,
			stopStatus: useLocalDaemonPolicyStore.getState().stopStatus,
			confirmOpen: false,
		}),
	update: {
		ChangedEnabled: ($, { enabled }) => $.evolve({ enabled }),
		ChangedStopStatus: ($, { stopStatus }) =>
			$.evolve({
				stopStatus,
				confirmOpen: $.model.confirmOpen && !($.model.stopStatus === 'stopping' && stopStatus !== 'stopping'),
			}),
		ToggledLocalDaemon: ($, { checked }) =>
			checked ? $.run(TurnOnLocalDaemon.make({})) : $.evolve({ confirmOpen: true }),
		ClickedRetry: ($) => $.run(RetryStoppingLocalDaemon.make({})),
		RequestedCloseStopDialog: ($) => $.evolve({ confirmOpen: false }),
	},
	subscriptions: () => [
		Subscription.make(
			'enabled',
			zustandStream(useSettingsStore, (state) => state.localDaemonEnabled).pipe(
				Stream.map((enabled) => LocalDaemonSettingMessage.ChangedEnabled({ enabled })),
			),
		),
		Subscription.make(
			'stop-status',
			zustandStream(useLocalDaemonPolicyStore, (state) => state.stopStatus).pipe(
				Stream.map((stopStatus) => LocalDaemonSettingMessage.ChangedStopStatus({ stopStatus })),
			),
		),
	],
	view: (h, { enabled, stopStatus, confirmOpen }) => {
		const stopping = stopStatus === 'stopping'
		return h.div.class('space-y-3').children(
			h.div.class('flex items-center justify-between gap-6').children(
				h.div
					.class('space-y-1')
					.children(
						Label(h).attr('for', 'local-daemon-enabled').children('Local daemon'),
						h.p
							.attr('id', 'local-daemon-description')
							.class('text-sm text-muted-foreground')
							.children('Run sessions on this device. Turn off to use remote hosts only.'),
						h.p
							.attr('id', 'local-daemon-warning')
							.class('text-sm text-muted-foreground')
							.children(
								'Turning this off interrupts sessions on this device. You need an online host to run sessions.',
							),
					),
				Switch(h, {
					checked: enabled,
					disabled: stopping,
					onCheckedChange: (checked) => LocalDaemonSettingMessage.ToggledLocalDaemon({ checked }),
				}).attrs({
					id: 'local-daemon-enabled',
					'aria-describedby': 'local-daemon-description local-daemon-warning',
				}),
			),
			stopping && !confirmOpen
				? h.p
						.attr('role', 'status')
						.class('text-sm text-muted-foreground')
						.children('Stopping the local daemon…')
				: undefined,
			stopStatus === 'failed' && !enabled
				? h.div
						.attr('role', 'alert')
						.class('flex items-start justify-between gap-6')
						.children(
							h.div
								.class('space-y-1')
								.children(
									h.p
										.class('text-sm font-medium text-destructive')
										.children('Could not stop the local daemon'),
									h.p
										.class('text-sm text-muted-foreground')
										.children(
											'Automatic startup is off, but a local daemon may still be running. Retry stopping it.',
										),
								),
							Button(h, { variant: 'outline', size: 'sm' })
								.on('click', LocalDaemonSettingMessage.ClickedRetry())
								.children('Retry'),
						)
				: undefined,
			LocalDaemonStopDialog(h, {
				props: { open: confirmOpen, onConfirm: confirmStop },
				onEmit: { RequestedClose: () => LocalDaemonSettingMessage.RequestedCloseStopDialog() },
			}),
		)
	},
})
