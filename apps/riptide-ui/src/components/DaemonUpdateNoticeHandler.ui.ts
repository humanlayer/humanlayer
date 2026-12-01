import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import { createElement } from 'react'
import { toast } from 'sonner'

import { CodeLayerToastButtons } from '@/components/CodeLayerToastButtons'
import { DismissableToastTitle } from '@/components/DismissableToastTitle'
import { navigate } from '@/effect-ui/router.ui'
import { type OutdatedHosts, outdatedHostsStream } from '@/hooks/live-queries/use-outdated-hosts.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { requestHostUpdate } from '@/hooks/use-request-host-update.ui'
import { buildConfig } from '@/lib/config'
import { formatRunningSessions } from '@/lib/host-stats'

export const DaemonUpdateNoticeHandlerMessage = UiSchema.TaggedEnum({
	ChangedLastNoticedAppVersion: { version: Schema.NullOr(Schema.String) },
	ChangedOutdatedHosts: { read: opaque<OutdatedHosts>() },
})

const DaemonUpdateNoticeHandlerModel = Schema.Struct({
	lastNoticedAppVersion: Schema.NullOr(Schema.String),
	outdated: opaque<OutdatedHosts>(),
	// The notice was asked for and the store has not yet said it was noticed: no second notice meanwhile.
	requested: Schema.Boolean,
})
type Model = typeof DaemonUpdateNoticeHandlerModel.Type

export const describeOutdatedHosts = (count: number, runningSessionCount: number): string => {
	const outdated =
		count === 1
			? '1 daemon runs an older version than this app'
			: `${count} daemons run an older version than this app`
	if (runningSessionCount === 0) {
		return outdated
	}
	return `${outdated}. Updating stops ${formatRunningSessions(runningSessionCount)}.`
}

const toastIdOf = (appVersion: string) => `daemons-out-of-date-${appVersion}`

// The global toaster outlives the handler that shows it, and sonner draws React nodes.
const showDaemonUpdateToast = ({
	toastId,
	description,
	canUpdateAll,
	onUpdateAll,
	onViewSettings,
}: {
	toastId: string
	description: string
	canUpdateAll: boolean
	onUpdateAll: () => void
	onViewSettings: () => void
}) => {
	toast(
		createElement(DismissableToastTitle, {
			title: 'Daemons out of date',
			titleClassName: 'font-bold text-[var(--terminal-warning)]',
			description,
			onDismiss: () => toast.dismiss(toastId),
		}),
		{
			id: toastId,
			duration: 8000,
			action: createElement(
				CodeLayerToastButtons,
				canUpdateAll
					? {
							action: { label: 'Update all', onClick: onUpdateAll },
							cancel: { label: 'View', onClick: onViewSettings },
							variant: 'warning',
							toastId,
						}
					: { action: { label: 'View', onClick: onViewSettings }, variant: 'warning', toastId },
			),
		},
	)
}

// Marks the version as noticed, then shows the toast. Its buttons outlive this run, so they run their own effects.
export const ShowDaemonNotice = Command.make(
	'app/daemon-update/ShowDaemonNotice',
	{
		args: {
			appVersion: Schema.String,
			description: Schema.String,
			canUpdateAll: Schema.Boolean,
			updatableHostIds: Schema.Array(Schema.String),
			targetDaemonVersion: Schema.NullOr(Schema.String),
		},
	},
	({ appVersion, description, canUpdateAll, updatableHostIds, targetDaemonVersion }) =>
		Effect.sync(() => {
			useSettingsStore.getState().setLastNoticedAppVersion(appVersion)

			const toastId = toastIdOf(appVersion)
			const openDaemonSettings = () => {
				toast.dismiss(toastId)
				void Effect.runPromise(navigate({ to: '/settings/daemons' }))
			}
			const updateAll = () => {
				toast.dismiss(toastId)
				if (!targetDaemonVersion) {
					return
				}
				for (const hostId of updatableHostIds) {
					void Effect.runPromise(
						requestHostUpdate({ hostId, version: targetDaemonVersion }).pipe(Effect.ignore),
					)
				}
				toast.success('Update requested')
			}

			showDaemonUpdateToast({
				toastId,
				description,
				canUpdateAll,
				onUpdateAll: updateAll,
				onViewSettings: openDaemonSettings,
			})
			return Component.noop
		}),
)

// The notice is due when this app version has not been noticed yet and a ready host list holds an outdated daemon.
const noticeCommandOf = (model: Model) => {
	const { outdatedHosts, targetDaemonVersion, isReady } = model.outdated
	if (
		model.requested ||
		model.lastNoticedAppVersion === buildConfig.version ||
		!isReady ||
		outdatedHosts.length === 0
	) {
		return null
	}
	const updatableHosts = targetDaemonVersion ? outdatedHosts.filter((host) => host.isUpdatable) : []
	const runningSessionCount = updatableHosts.reduce((total, host) => total + host.runningSessionCount, 0)
	const canUpdateAll =
		updatableHosts.length > 0 && runningSessionCount === 0 && !updatableHosts.some((host) => host.hasOldSelfUpdater)
	return ShowDaemonNotice.make({
		appVersion: buildConfig.version,
		description: describeOutdatedHosts(outdatedHosts.length, runningSessionCount),
		canUpdateAll,
		updatableHostIds: updatableHosts.map((host) => host.hostId),
		targetDaemonVersion,
	})
}

// Shows the "Daemons out of date" toast once per app version, when a daemon of the user's hosts runs an older version. Draws nothing.
// Draw it as `DaemonUpdateNoticeHandler(h, { props: {} })`.
export const DaemonUpdateNoticeHandler = Html.component({
	name: 'DaemonUpdateNoticeHandler',
	model: DaemonUpdateNoticeHandlerModel,
	message: DaemonUpdateNoticeHandlerMessage,
}).make({
	init: () => ({
		lastNoticedAppVersion: useSettingsStore.getState().lastNoticedAppVersion,
		outdated: { outdatedHosts: [], targetDaemonVersion: null, isReady: false },
		requested: false,
	}),
	update: {
		ChangedLastNoticedAppVersion: ($, { version }) => {
			const model = {
				...$.model,
				lastNoticedAppVersion: version,
				requested: version === buildConfig.version ? false : $.model.requested,
			}
			const notice = noticeCommandOf(model)
			return notice === null ? $.set(model) : $.set({ ...model, requested: true }).run(notice)
		},
		ChangedOutdatedHosts: ($, { read }) => {
			const model = { ...$.model, outdated: read }
			const notice = noticeCommandOf(model)
			return notice === null ? $.set(model) : $.set({ ...model, requested: true }).run(notice)
		},
	},
	subscriptions: () => [
		Subscription.make(
			'last-noticed-app-version',
			zustandStream(useSettingsStore, (state) => state.lastNoticedAppVersion).pipe(
				Stream.map((version) => DaemonUpdateNoticeHandlerMessage.ChangedLastNoticedAppVersion({ version })),
			),
		),
		Subscription.make(
			'outdated-hosts',
			outdatedHostsStream().pipe(
				Stream.map((read) => DaemonUpdateNoticeHandlerMessage.ChangedOutdatedHosts({ read })),
			),
		),
	],
	view: (h) => h.text(''),
})
