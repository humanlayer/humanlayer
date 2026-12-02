import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import type { UpgradeAffectedSessionCount } from '@/hooks/live-queries/useUpgradeAffectedSessionCount.ui'
import { upgradeAffectedSessionCountStream } from '@/hooks/live-queries/useUpgradeAffectedSessionCount.ui'
import { localHostIdStream, readLocalHostIdState } from '@/hooks/use-colocated.ui'
import { UpdateProvider, UpdateProviderMessage } from '@/hooks/use-update.ui'
import {
	applySafeUpdateEvent,
	canConfirmSafeUpdate,
	canForceUpdate,
	forceUpdateInstall,
	initialSafeUpdateState,
	safeUpdateInstall,
	type SafeUpdateEvent,
	type SafeUpdateState,
	safeUpdateView,
	type SafeUpdateView,
} from '@/hooks/useSafeUpdate.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'
import { openExternalUrl } from '@/integrations/desktop/external-url'
import { Dialog } from '@/minimalist/components/Dialog.ui'
import { Prose } from '@/minimalist/components/Prose.ui'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'

/** The part of the safe-update view the lines read. */
export type SafeUpdateLines = SafeUpdateView

/** What the update is about to do, or why it can't. Errors go to the dialog's error line instead. */
export function statusLine(state: SafeUpdateLines, isDownloading: boolean): string | null {
	if (isDownloading) return 'Downloading and installing…'
	if (state.isInterruptingSessions) return 'Stopping active sessions…'
	if (state.shutdownError || state.installError || state.isError) return null
	if (state.isLoading || !state.isReady) return 'Checking for active sessions…'
	const count = state.affectedSessionCount
	if (count > 0)
		return `Updating stops ${count} active ${count === 1 ? 'session' : 'sessions'} on this computer. Finish your work first, or choose Later.`
	return 'HumanLayer restarts after it updates.'
}

export function errorLine(state: SafeUpdateLines): string | null {
	if (state.shutdownError)
		return 'Could not stop active sessions, so the update did not start. Try again, or force the update to stop them anyway.'
	if (state.installError) return 'Could not install the update. Try again later.'
	if (state.isError) return 'Could not check for active sessions. Try again later.'
	return null
}

export function confirmLabel(state: SafeUpdateLines, isDownloading: boolean): string {
	if (isDownloading) return 'Installing…'
	if (state.isInterruptingSessions) return 'Stopping sessions…'
	if (state.affectedSessionCount > 0) return 'Stop sessions and update'
	return 'Update and restart'
}

const UpdateDialogMessage = UiSchema.TaggedEnum({
	ChangedAuthUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedLocalHostId: { localHostId: Schema.NullOr(Schema.String) },
	ChangedAffectedSessions: { affected: opaque<UpgradeAffectedSessionCount>() },
	ChangedUserInfo: { user: opaque<UserInfoState>() },
	ChangedHasUpdate: { hasUpdate: Schema.Boolean },
	AppliedSafeUpdateEvent: { event: opaque<SafeUpdateEvent>() },
	RequestedCloseUpdateDialog: {},
	RequestedConfirmUpdate: {},
	ClickedForceUpdate: {},
	ClickedReleaseNotes: {},
	RequestedToastUpdate: { text: Schema.String },
})

const InstallSafely = Command.make(
	'app/update-dialog/InstallSafely',
	{
		args: {
			user: opaque<UserInfoState>(),
			sessionIds: Schema.Array(Schema.String),
			hasUpdate: Schema.Boolean,
		},
		stream: true,
	},
	({ user, sessionIds, hasUpdate }) =>
		safeUpdateInstall({ user, sessionIds, hasUpdate }).pipe(
			Stream.map((event) => UpdateDialogMessage.AppliedSafeUpdateEvent({ event })),
		),
)

const InstallForced = Command.make(
	'app/update-dialog/InstallForced',
	{ args: { hasUpdate: Schema.Boolean }, stream: true },
	({ hasUpdate }) =>
		forceUpdateInstall(hasUpdate).pipe(
			Stream.map((event) => UpdateDialogMessage.AppliedSafeUpdateEvent({ event })),
		),
)

const OpenReleaseNotes = Command.make(
	'app/update-dialog/OpenReleaseNotes',
	{ args: { url: Schema.String } },
	({ url }) => Effect.tryPromise(() => openExternalUrl(url)).pipe(Effect.ignore, Effect.as(Component.noop)),
)

const NO_AFFECTED_SESSIONS: UpgradeAffectedSessionCount = {
	affectedSessionCount: 0,
	affectedSessionIds: [],
	isLoading: false,
	isReady: false,
	isError: false,
}

const NO_USER: UserInfoState = {
	dbOrganizationId: undefined,
	userId: undefined,
	commitTrackingEnabled: false,
	prTrackingEnabled: false,
	isLoading: true,
}

/**
 * The app update: what's new, what installing stops, and the install itself. Draw it only while the update modal is open,
 * under an `UpdateProvider` (which it reads, and closes with `RequestedUpdateModalOpen({ open: false })`) and a `UiProvider`
 * (which shows its toasts).
 *   UpdateDialog(h, { props: {} })
 */
export const UpdateDialog = Html.component({
	name: 'UpdateDialog',
	props: Schema.Struct({}),
	model: Schema.Struct({
		safe: opaque<SafeUpdateState>(),
		userId: Schema.NullOr(Schema.String),
		localHostId: Schema.NullOr(Schema.String),
		hasUpdate: Schema.Boolean,
		affected: opaque<UpgradeAffectedSessionCount>(),
		user: opaque<UserInfoState>(),
	}),
	message: UpdateDialogMessage,
	reads: {
		updates: {
			owner: UpdateProvider,
			onChange: (value) => UpdateDialogMessage.ChangedHasUpdate({ hasUpdate: value.update !== null }),
		},
	},
}).make({
	init: () => ({
		safe: initialSafeUpdateState,
		userId: null,
		localHostId: readLocalHostIdState().localHostId,
		hasUpdate: true,
		affected: NO_AFFECTED_SESSIONS,
		user: NO_USER,
	}),
	update: {
		ChangedAuthUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedLocalHostId: ($, { localHostId }) => $.evolve({ localHostId }),
		ChangedAffectedSessions: ($, { affected }) => $.evolve({ affected }),
		ChangedUserInfo: ($, { user }) => $.evolve({ user }),
		ChangedHasUpdate: ($, { hasUpdate }) => $.evolve({ hasUpdate }),
		AppliedSafeUpdateEvent: ($, { event }) => $.evolve({ safe: applySafeUpdateEvent($.model.safe, event) }),
		RequestedCloseUpdateDialog: ($) =>
			$.send(UpdateProvider, UpdateProviderMessage.RequestedUpdateModalOpen({ open: false })),
		RequestedConfirmUpdate: ($) => {
			const { update, isDownloading } = $.reads.updates
			const view = safeUpdateView({ state: $.model.safe, isDownloading, affected: $.model.affected })
			if (!canConfirmSafeUpdate(view)) {
				return $.model
			}
			return $.evolve({}).run(
				InstallSafely.make({
					user: $.model.user,
					sessionIds: [...view.affectedSessionIds],
					hasUpdate: update !== null,
				}),
			)
		},
		ClickedForceUpdate: ($) => {
			const { update, isDownloading } = $.reads.updates
			const view = safeUpdateView({ state: $.model.safe, isDownloading, affected: $.model.affected })
			return canForceUpdate(view) ? $.evolve({}).run(InstallForced.make({ hasUpdate: update !== null })) : $.model
		},
		ClickedReleaseNotes: ($) => {
			const { changelogUrl } = $.reads.updates
			return changelogUrl ? $.evolve({}).run(OpenReleaseNotes.make({ url: changelogUrl })) : $.model
		},
		RequestedToastUpdate: ($, { text }) => $.send(UiProvider, UiStateMessage.ShowedToast({ text })),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'auth-user-id',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => auth.user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => UpdateDialogMessage.ChangedAuthUserId({ userId })),
			),
		),
		Subscription.make(
			'local-host-id',
			localHostIdStream().pipe(
				Stream.map((localHostId) => UpdateDialogMessage.ChangedLocalHostId({ localHostId })),
			),
		),
		Subscription.make(
			'user-info',
			userInfoStream().pipe(Stream.map((user) => UpdateDialogMessage.ChangedUserInfo({ user }))),
		),
		Subscription.make(
			'upgrade-affected',
			[model.userId, model.localHostId, model.hasUpdate],
			([userId, localHostId, enabled]) =>
				upgradeAffectedSessionCountStream({ userId, localHostId, enabled }).pipe(
					Stream.map((affected) => UpdateDialogMessage.ChangedAffectedSessions({ affected })),
				),
		),
	],
	view: (h, model) => {
		const { update, isDownloading: providerDownloading, urgency, changelogUrl } = h.reads.updates
		if (!update) {
			return h.text('')
		}
		const state = safeUpdateView({
			state: model.safe,
			isDownloading: providerDownloading,
			affected: model.affected,
		})
		const { isDownloading } = state
		const status = statusLine(state, isDownloading)
		return Dialog(h, {
			title: urgency === 'critical' ? 'Install this update now' : 'Update available',
			description: `v${update.currentVersion} → v${update.version}${urgency === 'critical' ? '. It fixes a serious problem, so install it as soon as you can.' : ''}`,
			busy: state.closeDisabled,
			error: errorLine(state),
			onClose: UpdateDialogMessage.RequestedCloseUpdateDialog(),
			onSubmit: UpdateDialogMessage.RequestedConfirmUpdate(),
			children: [
				update.body.trim()
					? h.div.class('update-notes').children(
							Prose(h, {
								props: { text: update.body },
								onEmit: {
									RequestedToast: ({ text }) => UpdateDialogMessage.RequestedToastUpdate({ text }),
								},
							}),
						)
					: null,
				changelogUrl
					? h.button
							.attrs({ type: 'button' })
							.class('update-link')
							.on('click', UpdateDialogMessage.ClickedReleaseNotes())
							.children('All release notes')
					: null,
				status ? h.p.class('update-status').children(status) : null,
				h.div
					.class('dialog-actions')
					.children(
						state.shutdownError
							? h.button
									.attrs({ type: 'button' })
									.class('btn aside')
									.disabled(state.closeDisabled)
									.on('click', UpdateDialogMessage.ClickedForceUpdate())
									.children('Force update')
							: null,
						h.button
							.attrs({ type: 'button' })
							.class('btn')
							.disabled(state.closeDisabled)
							.on('click', UpdateDialogMessage.RequestedCloseUpdateDialog())
							.children('Later'),
						h.button
							.attrs({ type: 'submit' })
							.class('btn primary')
							.disabled(state.confirmDisabled)
							.children(confirmLabel(state, isDownloading), ' ', h.span.class('kbd inv').children('⌘⏎')),
					),
			],
		})
	},
})
