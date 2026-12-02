import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	Dialog,
	DialogContent,
	DialogDescriptionDiv,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { Download } from 'lucide'
import { toast } from 'sonner'

import { MarkdownRenderer } from '@/components/MarkdownRenderer.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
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
	type SafeUpdateView,
	safeUpdateView,
} from '@/hooks/useSafeUpdate.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'
import { openExternal } from '@/lib/url-opener'

const UpdateDetailsDialogMessage = UiSchema.TaggedEnum({
	ChangedAuthUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedLocalHostId: { localHostId: Schema.NullOr(Schema.String) },
	ChangedAffectedSessions: { affected: opaque<UpgradeAffectedSessionCount>() },
	ChangedUserInfo: { user: opaque<UserInfoState>() },
	// What the hotkey Subscriptions and the sessions query depend on, from the provider's shared value.
	ChangedUpdates: { hasUpdate: Schema.Boolean, isDownloading: Schema.Boolean, updateModalOpen: Schema.Boolean },
	AppliedSafeUpdateEvent: { event: opaque<SafeUpdateEvent>() },
	// `handleCancel`, from the Later button, the Escape hotkey and the dialog's close button.
	RequestedCancelUpdate: {},
	RequestedOpenUpdateDetails: {},
	// `handleConfirm`, from the confirm button and the mod+enter hotkey.
	RequestedConfirmUpdate: {},
	ClickedForceUpdate: {},
	ClickedChangelog: {},
})

const InstallSafely = Command.make(
	'app/update-details-dialog/InstallSafely',
	{
		args: {
			user: opaque<UserInfoState>(),
			sessionIds: Schema.Array(Schema.String),
			hasUpdate: Schema.Boolean,
		},
		stream: true,
	},
	({ user, sessionIds, hasUpdate }) =>
		safeUpdateInstall({
			user,
			sessionIds,
			hasUpdate,
			onShutdownError: () => toast.error('Failed to interrupt active sessions. Update not started.'),
		}).pipe(Stream.map((event) => UpdateDetailsDialogMessage.AppliedSafeUpdateEvent({ event }))),
)

const InstallForced = Command.make(
	'app/update-details-dialog/InstallForced',
	{ args: { hasUpdate: Schema.Boolean }, stream: true },
	({ hasUpdate }) =>
		forceUpdateInstall(hasUpdate).pipe(
			Stream.map((event) => UpdateDetailsDialogMessage.AppliedSafeUpdateEvent({ event })),
		),
)

const OpenChangelog = Command.make(
	'app/update-details-dialog/OpenChangelog',
	{ args: { url: Schema.String } },
	({ url }) => Effect.tryPromise(() => openExternal(url)).pipe(Effect.ignore, Effect.as(Component.noop)),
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

const getConfirmButtonLabel = (
	isDownloading: boolean,
	isInterruptingSessions: boolean,
	hasAffectedSessions: boolean,
): string => {
	if (isDownloading) {
		return 'Installing...'
	}
	if (isInterruptingSessions) {
		return 'Interrupting...'
	}
	if (hasAffectedSessions) {
		return 'Interrupt All Sessions & Update'
	}
	return 'Update & Restart'
}

const progressLine = <Msg>(h: Html.H<Msg>, text: string) =>
	h.div
		.class('flex items-center gap-2 font-mono text-sm text-muted-foreground')
		.children(SyncGridAnimation(h, { variant: 'snake', size: 'xs', speed: 120 }), h.span.children(text))

const getUpdateStatusMessage = <Msg>(h: Html.H<Msg>, state: SafeUpdateView) => {
	if (state.isDownloading) {
		return progressLine(h, 'Downloading and installing update…')
	}
	if (state.isInterruptingSessions) {
		return progressLine(h, 'Interrupting active sessions…')
	}
	if (state.shutdownError) {
		return h.p
			.class('text-sm text-destructive')
			.children(
				'The update could not stop sessions safely. Retry, choose Later, or force the update. Forcing will interrupt any active sessions.',
			)
	}
	if (state.isError) {
		return h.p.class('text-sm text-destructive').children('Could not check active sessions. Try again later.')
	}
	if (state.isLoading || !state.isReady) {
		return h.p.class('text-sm text-muted-foreground').children('Checking active sessions...')
	}
	if (state.affectedSessionCount > 0) {
		return h.p
			.class('text-sm text-destructive')
			.children(
				`Updating will interrupt ${state.affectedSessionCount} ${state.affectedSessionCount === 1 ? 'active session' : 'active sessions'} on this device. Finish your work before updating, or choose Later.`,
			)
	}
	return h.p
		.class('text-sm text-muted-foreground')
		.children('The application will restart after updating. You can come back to your current session afterward.')
}

/**
 * The app update dialog: what is new, what installing interrupts, and the install itself. Draw it once, under an
 * `UpdateProvider` (its modal flag, update and download state, which it reads and closes with
 * `RequestedUpdateModalOpen({ open: false })`): `UpdateDetailsDialog(h, { props: {} })`. It draws nothing while the
 * provider has no update or the modal is closed, and it keeps the update dialog's hotkey scope and its mod+enter and
 * Escape shortcuts while the modal is open.
 */
export const UpdateDetailsDialog = Html.component({
	name: 'UpdateDetailsDialog',
	props: Schema.Struct({}),
	model: Schema.Struct({
		safe: opaque<SafeUpdateState>(),
		userId: Schema.NullOr(Schema.String),
		localHostId: Schema.NullOr(Schema.String),
		hasUpdate: Schema.Boolean,
		isDownloading: Schema.Boolean,
		updateModalOpen: Schema.Boolean,
		affected: opaque<UpgradeAffectedSessionCount>(),
		user: opaque<UserInfoState>(),
	}),
	message: UpdateDetailsDialogMessage,
	reads: {
		updates: {
			owner: UpdateProvider,
			onChange: (value) =>
				UpdateDetailsDialogMessage.ChangedUpdates({
					hasUpdate: value.update !== null,
					isDownloading: value.isDownloading,
					updateModalOpen: value.updateModalOpen,
				}),
		},
	},
	restore: false,
}).make({
	init: () => ({
		safe: initialSafeUpdateState,
		userId: null,
		localHostId: readLocalHostIdState().localHostId,
		hasUpdate: false,
		isDownloading: false,
		updateModalOpen: false,
		affected: NO_AFFECTED_SESSIONS,
		user: NO_USER,
	}),
	update: {
		ChangedAuthUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedLocalHostId: ($, { localHostId }) => $.evolve({ localHostId }),
		ChangedAffectedSessions: ($, { affected }) => $.evolve({ affected }),
		ChangedUserInfo: ($, { user }) => $.evolve({ user }),
		ChangedUpdates: ($, { hasUpdate, isDownloading, updateModalOpen }) =>
			$.evolve({ hasUpdate, isDownloading, updateModalOpen }),
		AppliedSafeUpdateEvent: ($, { event }) => $.evolve({ safe: applySafeUpdateEvent($.model.safe, event) }),
		RequestedCancelUpdate: ($) => {
			const view = safeUpdateView({
				state: $.model.safe,
				isDownloading: $.reads.updates.isDownloading,
				affected: $.model.affected,
			})
			if (view.closeDisabled) {
				return $.model
			}
			return $.send(UpdateProvider, UpdateProviderMessage.RequestedUpdateModalOpen({ open: false }))
		},
		RequestedOpenUpdateDetails: ($) =>
			$.send(UpdateProvider, UpdateProviderMessage.RequestedUpdateModalOpen({ open: true })),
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
		ClickedChangelog: ($) => {
			const { changelogUrl } = $.reads.updates
			return changelogUrl ? $.evolve({}).run(OpenChangelog.make({ url: changelogUrl })) : $.model
		},
	},
	subscriptions: ({ model }) => {
		const state = safeUpdateView({
			state: model.safe,
			isDownloading: model.isDownloading,
			affected: model.affected,
		})
		return [
			Subscription.make(
				'auth-user-id',
				bridgeStream(AuthBridge).pipe(
					Stream.map((auth) => auth.user?.id ?? null),
					Stream.changes,
					Stream.map((userId) => UpdateDetailsDialogMessage.ChangedAuthUserId({ userId })),
				),
			),
			Subscription.make(
				'local-host-id',
				localHostIdStream().pipe(
					Stream.map((localHostId) => UpdateDetailsDialogMessage.ChangedLocalHostId({ localHostId })),
				),
			),
			Subscription.make(
				'user-info',
				userInfoStream().pipe(Stream.map((user) => UpdateDetailsDialogMessage.ChangedUserInfo({ user }))),
			),
			Subscription.make(
				'upgrade-affected',
				[model.userId, model.localHostId, model.hasUpdate],
				([userId, localHostId, enabled]) =>
					upgradeAffectedSessionCountStream({ userId, localHostId, enabled }).pipe(
						Stream.map((affected) => UpdateDetailsDialogMessage.ChangedAffectedSessions({ affected })),
					),
			),
			// The boundary is drawn only with an update, as the React one was.
			model.updateModalOpen &&
				model.hasUpdate &&
				Subscription.make('scope', hotkeyScopeStream({ scope: HOTKEY_SCOPES.UPDATE_DIALOG })),
			model.updateModalOpen &&
				!state.confirmDisabled &&
				Subscription.make(
					'confirm-hotkey',
					hotkeyStream('mod+enter', {
						scopes: [HOTKEY_SCOPES.UPDATE_DIALOG],
						enableOnFormTags: true,
						preventDefault: true,
						stopPropagation: true,
					}).pipe(Stream.map(() => UpdateDetailsDialogMessage.RequestedConfirmUpdate())),
				),
			model.updateModalOpen &&
				!state.closeDisabled &&
				Subscription.make(
					'cancel-hotkey',
					hotkeyStream('escape', {
						scopes: [HOTKEY_SCOPES.UPDATE_DIALOG],
						enableOnFormTags: true,
						preventDefault: true,
						stopPropagation: true,
					}).pipe(Stream.map(() => UpdateDetailsDialogMessage.RequestedCancelUpdate())),
				),
		]
	},
	view: (h, model) => {
		const { update, urgency, changelogUrl, updateModalOpen, isDownloading: providerDownloading } = h.reads.updates
		if (!update) {
			return h.text('')
		}
		const state = safeUpdateView({
			state: model.safe,
			isDownloading: providerDownloading,
			affected: model.affected,
		})
		const hasAffectedSessions = state.affectedSessionCount > 0
		const confirmButtonLabel = getConfirmButtonLabel(
			state.isDownloading,
			state.isInterruptingSessions,
			hasAffectedSessions,
		)
		return Dialog(h, {
			props: { open: updateModalOpen },
			onEmit: {
				RequestedOpen: () => UpdateDetailsDialogMessage.RequestedOpenUpdateDetails(),
				// Escape and outside presses were prevented on the Radix content; the hotkey owns Escape.
				RequestedClose: ({ reason }) =>
					reason === 'close-press' || reason === 'trigger-press'
						? UpdateDetailsDialogMessage.RequestedCancelUpdate()
						: undefined,
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					class: 'update-details-dialog grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden max-h-[85vh]',
					style: { width: 'min(90%, 44rem)', maxWidth: 'min(90%, 44rem)' },
					children: [
						DialogHeader(h).children(
							DialogTitle(h, dialog, { class: 'flex items-center gap-2 text-base font-bold' }).children(
								Icon(h, 'Download', Download, { class: 'h-4 w-4 text-[var(--terminal-success)]' }),
								urgency === 'critical' ? '[URGENT] Update Available' : 'Update Available',
							),
							DialogDescriptionDiv(h, dialog, { class: 'space-y-3 text-sm' }).children(
								h.div.class('flex items-center gap-4 font-mono').children(
									h.span
										.class('text-muted-foreground')
										.children(`Current: v${update.currentVersion}`),
									h.span.class('text-[var(--terminal-success)]').children(`→ v${update.version}`),
									changelogUrl
										? h.span.class('text-muted-foreground').children(
												'(',
												h.a
													.attrs({ href: changelogUrl })
													.class(
														'text-accent underline hover:text-accent/80 transition-colors',
													)
													.on('click', UpdateDetailsDialogMessage.ClickedChangelog(), {
														preventDefault: true,
													})
													.children('View full changelog'),
												')',
											)
										: null,
								),
								urgency === 'critical'
									? h.p
											.class('font-bold text-foreground')
											.children('It is strongly recommended to apply this update immediately.')
									: null,
							),
						),
						update.body.trim()
							? h.div.class('overflow-y-auto text-sm').children(
									MarkdownRenderer(h, {
										key: 'notes',
										props: { content: update.body, sessionTaskId: null },
									}),
								)
							: h.div,
						h.div.class('space-y-3').children(
							getUpdateStatusMessage(h, state),
							DialogFooter(h).children(
								Button(h, { variant: 'secondary' })
									.disabled(state.closeDisabled)
									.on('click', UpdateDetailsDialogMessage.RequestedCancelUpdate())
									.children(
										'Later',
										!state.closeDisabled
											? KeyboardShortcut(h, { size: 'xs' }).children('Esc')
											: null,
									),
								state.shutdownError
									? Button(h, { variant: 'destructive' })
											.disabled(state.closeDisabled)
											.on('click', UpdateDetailsDialogMessage.ClickedForceUpdate())
											.children('Force Update & Restart')
									: null,
								Button(h, {
									variant:
										hasAffectedSessions || state.isInterruptingSessions
											? 'destructive'
											: 'loud-success-cta',
								})
									.disabled(state.confirmDisabled)
									.on('click', UpdateDetailsDialogMessage.RequestedConfirmUpdate())
									.children(
										confirmButtonLabel,
										!state.closeDisabled && state.isReady
											? KeyboardShortcut(h, { size: 'xs' }).children('⌘+ENTER')
											: null,
									),
							),
						),
					],
				}) ?? h.text(''),
		})
	},
})
