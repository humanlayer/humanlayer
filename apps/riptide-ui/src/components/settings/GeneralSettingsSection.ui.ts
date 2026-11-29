import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { and, eq } from '@tanstack/db'
import { Effect, Schema, Stream } from 'effect'
import { Lock, LockOpen, Minus, Plus } from 'lucide'

import { DirectorySearchInputWithFilesystem } from '@/components/DirectorySearchInputWithFilesystem.ui'
import { EditorSelector } from '@/components/EditorSelector.ui'
import { updateUserSettings } from '@/components/settings/AgentSettingsSection.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { recentDirectoriesOf, recentDirectoriesStream } from '@/hooks/live-queries/useRecentDirectories.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { validateDirectoryExists } from '@/integrations/desktop/filesystem'
import { DEFAULT_ZOOM_LEVEL, MAX_ZOOM_LEVEL, MIN_ZOOM_LEVEL, ZOOM_STEP } from '@/integrations/desktop/zoom'
import { isDesktop } from '@/lib/utils'

const NOTIFICATION_SOUND_URL = '/sounds/notification.mp3'

type SettingsState = ReturnType<typeof useSettingsStore.getState>

const selectGeneralSettings = (state: SettingsState) => ({
	defaultEditor: state.defaultEditor,
	showSessionCosts: state.showSessionCosts,
	contextWarningEnabled: state.contextWarningEnabled,
	notificationSoundsEnabled: state.notificationSoundsEnabled,
	notificationVolume: state.notificationVolume,
	diffStyle: state.diffStyle,
	zoomLevel: state.zoomLevel,
	zoomScrollLockEnabled: state.zoomScrollLockEnabled,
	streamingRenderingEnabled: state.streamingRenderingEnabled,
	preferBatchQueueDelivery: state.preferBatchQueueDelivery,
	defaultDirectory: state.defaultDirectory,
})
type GeneralSettings = ReturnType<typeof selectGeneralSettings>

const sameSettings = (left: GeneralSettings, right: GeneralSettings) => {
	const rightValues = new Map(Object.entries(right))
	return Object.entries(left).every(([key, value]) => rightValues.get(key) === value)
}

const EditorChoice = Schema.Literals(['system', 'cursor', 'code', 'zed'])
const DiffStyleChoice = Schema.Literals(['unified', 'split'])
// The switches that only write the local store.
const StoredToggle = Schema.Literals([
	'streamingRenderingEnabled',
	'showSessionCosts',
	'contextWarningEnabled',
	'zoomScrollLockEnabled',
])

const GeneralSettingsSectionMessage = UiSchema.TaggedEnum({
	ChangedSettings: { settings: opaque<GeneralSettings>() },
	ChangedUser: { userId: Schema.NullOr(Schema.String) },
	ChangedSettingsHost: { hostId: Schema.NullOr(Schema.String) },
	ChangedRecentDirectories: { directories: Schema.Array(Schema.String) },
	PickedEditor: { editor: EditorChoice },
	RequestedDefaultDirectory: { value: Schema.String },
	ValidatedDefaultDirectory: { path: Schema.String },
	CompletedValidateDefaultDirectory: { valid: Schema.Boolean, fallback: Schema.String },
	ToggledBatchQueueDelivery: { checked: Schema.Boolean },
	ToggledStoredSetting: { setting: StoredToggle, checked: Schema.Boolean },
	ToggledNotificationSounds: { checked: Schema.Boolean },
	ChangedNotificationVolume: { volume: Schema.Number },
	ReleasedNotificationVolume: {},
	ToggledSplitDiff: { checked: Schema.Boolean },
	ClickedDecreaseZoom: {},
	ClickedIncreaseZoom: {},
	ClickedResetZoom: {},
	ClickedToggleZoomScrollLock: {},
})

const playNotificationSound = (volume: number) =>
	Effect.suspend(() => {
		const audio = new Audio(NOTIFICATION_SOUND_URL)
		audio.volume = volume
		return Effect.tryPromise(() => audio.play())
	}).pipe(Effect.catch(() => Effect.void))

const SetDefaultEditor = Command.make(
	'app/settings/SetDefaultEditor',
	{ args: { editor: EditorChoice } },
	({ editor }) =>
		Effect.sync(() => useSettingsStore.getState().setDefaultEditor(editor)).pipe(Effect.as(Component.noop)),
)

// Only a directory that exists is committed to the store; otherwise the field goes back to the stored one.
const ValidateDefaultDirectory = Command.make(
	'app/settings/ValidateDefaultDirectory',
	{ args: { path: Schema.String, fallback: Schema.String } },
	({ path, fallback }) =>
		Effect.tryPromise(() => validateDirectoryExists(path)).pipe(
			Effect.tap((result) =>
				Effect.sync(() => {
					if (result.valid) {
						useSettingsStore.getState().setDefaultDirectory(path)
					}
				}),
			),
			Effect.match({
				onSuccess: (result) =>
					GeneralSettingsSectionMessage.CompletedValidateDefaultDirectory({ valid: result.valid, fallback }),
				onFailure: () => Component.noop,
			}),
		),
)

const SetBatchQueueDelivery = Command.make(
	'app/settings/SetBatchQueueDelivery',
	{ args: { checked: Schema.Boolean } },
	({ checked }) =>
		Effect.sync(() => {
			const store = useSettingsStore.getState()
			store.setPreferBatchQueueDelivery(checked)
			store.markMutationInFlight()
		}).pipe(Effect.andThen(updateUserSettings({ preferBatchQueueDelivery: checked })), Effect.as(Component.noop)),
)

const SetStoredSetting = Command.make(
	'app/settings/SetStoredSetting',
	{ args: { setting: StoredToggle, checked: Schema.Boolean } },
	({ setting, checked }) =>
		Effect.sync(() => {
			const store = useSettingsStore.getState()
			if (setting === 'streamingRenderingEnabled') {
				store.setStreamingRenderingEnabled(checked)
			} else if (setting === 'showSessionCosts') {
				store.setShowSessionCosts(checked)
			} else if (setting === 'contextWarningEnabled') {
				store.setContextWarningEnabled(checked)
			} else {
				store.setZoomScrollLockEnabled(checked)
			}
		}).pipe(Effect.as(Component.noop)),
)

const SetNotificationSounds = Command.make(
	'app/settings/SetNotificationSounds',
	{ args: { enabled: Schema.Boolean, volume: Schema.Number } },
	({ enabled, volume }) =>
		Effect.sync(() => useSettingsStore.getState().setNotificationSoundsEnabled(enabled)).pipe(
			Effect.andThen(enabled ? playNotificationSound(volume) : Effect.void),
			Effect.as(Component.noop),
		),
)

const SetNotificationVolume = Command.make(
	'app/settings/SetNotificationVolume',
	{ args: { volume: Schema.Number } },
	({ volume }) =>
		Effect.sync(() => useSettingsStore.getState().setNotificationVolume(volume)).pipe(Effect.as(Component.noop)),
)

const PlayNotificationSound = Command.make(
	'app/settings/PlayNotificationSound',
	{ args: { volume: Schema.Number } },
	({ volume }) => playNotificationSound(volume).pipe(Effect.as(Component.noop)),
)

const SetDiffStyle = Command.make('app/settings/SetDiffStyle', { args: { style: DiffStyleChoice } }, ({ style }) =>
	Effect.sync(() => useSettingsStore.getState().setDiffStyle(style)).pipe(Effect.as(Component.noop)),
)

const SetZoomLevel = Command.make('app/settings/SetZoomLevel', { args: { level: Schema.Number } }, ({ level }) =>
	Effect.sync(() => useSettingsStore.getState().setZoomLevel(level)).pipe(Effect.as(Component.noop)),
)

const zoomedBy = (zoomLevel: number, step: number) =>
	Math.round(Math.min(Math.max(zoomLevel + step, MIN_ZOOM_LEVEL), MAX_ZOOM_LEVEL) * 100) / 100

const GeneralSettingsSectionDef = Html.component({
	name: 'GeneralSettingsSection',
	model: Schema.Struct({
		settings: opaque<GeneralSettings>(),
		userId: Schema.NullOr(Schema.String),
		settingsHostId: Schema.NullOr(Schema.String),
		recentDirectories: Schema.Array(Schema.String),
		// Local state for the directory input: only committed to the store on blur when valid.
		localDirectory: Schema.String,
	}),
	message: GeneralSettingsSectionMessage,
})

// The general settings page. `GeneralSettingsSection(h, { props: {} })`.
export const GeneralSettingsSection = GeneralSettingsSectionDef.make({
	init: () => {
		const settings = selectGeneralSettings(useSettingsStore.getState())
		return {
			settings,
			userId: null,
			settingsHostId: null,
			recentDirectories: [],
			localDirectory: settings.defaultDirectory,
		}
	},
	update: {
		ChangedSettings: ($, { settings }) => $.evolve({ settings }),
		ChangedUser: ($, { userId }) => $.evolve({ userId }),
		ChangedSettingsHost: ($, { hostId }) => $.evolve({ settingsHostId: hostId }),
		ChangedRecentDirectories: ($, { directories }) => $.evolve({ recentDirectories: directories }),
		PickedEditor: ($, { editor }) => $.run(SetDefaultEditor.make({ editor })),
		RequestedDefaultDirectory: ($, { value }) => $.evolve({ localDirectory: value }),
		ValidatedDefaultDirectory: ($, { path }) =>
			path.trim()
				? $.run(ValidateDefaultDirectory.make({ path, fallback: $.model.settings.defaultDirectory }))
				: $.model,
		CompletedValidateDefaultDirectory: ($, { valid, fallback }) =>
			valid ? $.model : $.evolve({ localDirectory: fallback }),
		ToggledBatchQueueDelivery: ($, { checked }) => $.run(SetBatchQueueDelivery.make({ checked })),
		ToggledStoredSetting: ($, { setting, checked }) => $.run(SetStoredSetting.make({ setting, checked })),
		ToggledNotificationSounds: ($, { checked }) =>
			$.run(SetNotificationSounds.make({ enabled: checked, volume: $.model.settings.notificationVolume })),
		ChangedNotificationVolume: ($, { volume }) =>
			$.evolve({ settings: (settings) => ({ ...settings, notificationVolume: volume }) }).run(
				SetNotificationVolume.make({ volume }),
			),
		ReleasedNotificationVolume: ($) =>
			$.run(PlayNotificationSound.make({ volume: $.model.settings.notificationVolume })),
		ToggledSplitDiff: ($, { checked }) => $.run(SetDiffStyle.make({ style: checked ? 'split' : 'unified' })),
		ClickedDecreaseZoom: ($) =>
			$.run(SetZoomLevel.make({ level: zoomedBy($.model.settings.zoomLevel, -ZOOM_STEP) })),
		ClickedIncreaseZoom: ($) =>
			$.run(SetZoomLevel.make({ level: zoomedBy($.model.settings.zoomLevel, ZOOM_STEP) })),
		ClickedResetZoom: ($) => $.run(SetZoomLevel.make({ level: DEFAULT_ZOOM_LEVEL })),
		ClickedToggleZoomScrollLock: ($) =>
			$.run(
				SetStoredSetting.make({
					setting: 'zoomScrollLockEnabled',
					checked: !$.model.settings.zoomScrollLockEnabled,
				}),
			),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'settings',
			zustandStream(useSettingsStore, selectGeneralSettings).pipe(
				Stream.changesWith(sameSettings),
				Stream.map((settings) => GeneralSettingsSectionMessage.ChangedSettings({ settings })),
			),
		),
		Subscription.make(
			'user',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => auth.user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => GeneralSettingsSectionMessage.ChangedUser({ userId })),
			),
		),
		Subscription.make('settings-host', [model.userId], ([userId]) =>
			syncLiveQueryStream((q, { onlineHostsCollection }) => {
				if (!userId) {
					return undefined
				}
				return q
					.from({ hosts: onlineHostsCollection })
					.where(({ hosts }) => and(eq(hosts.user_id, userId), eq(hosts.status, 'online')))
					.select(({ hosts }) => ({ host_id: hosts.host_id }))
					.orderBy(({ hosts }) => hosts.host_id, 'asc')
			}).pipe(
				Stream.map((read) =>
					GeneralSettingsSectionMessage.ChangedSettingsHost({ hostId: read.data?.[0]?.host_id ?? null }),
				),
			),
		),
		// The React page passed no user id, so this lists nothing, as it did.
		Subscription.make('recent-directories', [model.settingsHostId], ([hostId]) =>
			recentDirectoriesStream(hostId ?? undefined, null).pipe(
				Stream.map((read) =>
					GeneralSettingsSectionMessage.ChangedRecentDirectories({
						directories: recentDirectoriesOf(read.data),
					}),
				),
			),
		),
	],
	view: (h, { settings, recentDirectories, localDirectory }) => {
		const volumePercent = Math.round(settings.notificationVolume * 100)
		return h.div.class('flex flex-col gap-x-8 gap-y-8 2xl:flex-row 2xl:items-start').children(
			h.section.class('max-w-3xl space-y-4 2xl:flex-1').children(
				h.h3.class('text-sm font-semibold').children('Defaults'),

				h.div.class('space-y-2').children(
					Label(h, { class: 'text-sm font-medium' }).children('Default Editor'),
					EditorSelector(h, {
						key: 'default-editor',
						parent: h.div
							.class('flex items-center gap-4')
							.children(
								h.p
									.class('text-sm text-muted-foreground')
									.children(
										'Set your default editor for opening session directories. Use',
										' ',
										h.kbd.class('px-1 py-0.5 text-sm bg-muted/50 rounded').children('⌘+⇧+O'),
										" to quickly open the current session's directory.",
									),
							),
						value: settings.defaultEditor,
						onValueChange: (editor) => GeneralSettingsSectionMessage.PickedEditor({ editor }),
					}),
				),

				h.div.class('space-y-2').children(
					Label(h, { class: 'text-sm font-medium' }).children('Default Directory'),
					h.p
						.class('text-sm text-muted-foreground')
						.children('Default working directory for new tasks and one-off sessions.'),
					DirectorySearchInputWithFilesystem(h, {
						props: { value: localDirectory, recentDirectories },
						onEmit: {
							RequestedValue: ({ value }) =>
								GeneralSettingsSectionMessage.RequestedDefaultDirectory({ value }),
							Confirmed: () => undefined,
							Validated: ({ path }) => GeneralSettingsSectionMessage.ValidatedDefaultDirectory({ path }),
						},
					}),
				),

				h.div.class('space-y-2').children(
					Label(h, { class: 'text-sm font-medium' }).children('Batch Queue Delivery'),
					h.div.class('flex items-center justify-between gap-4').children(
						h.p
							.class('text-sm text-muted-foreground')
							.children(
								'Send all queued messages together as soon as the session is ready. Turn off to send them one at a time, waiting for the agent between each.',
							),
						Switch(h, {
							checked: settings.preferBatchQueueDelivery,
							onCheckedChange: (checked) =>
								GeneralSettingsSectionMessage.ToggledBatchQueueDelivery({ checked }),
						}),
					),
				),
			),

			h.section.class('max-w-3xl space-y-4 2xl:flex-1').children(
				h.h3.class('text-sm font-semibold').children('Display & Interaction'),

				h.div.class('space-y-2').children(
					Label(h, { class: 'text-sm font-medium' }).children('Show Agent Streaming'),
					h.div.class('flex items-center justify-between gap-4').children(
						h.p
							.class('text-sm text-muted-foreground')
							.children(
								'Show assistant output while it is still being generated. Turn off to only show completed messages.',
							),
						Switch(h, {
							checked: settings.streamingRenderingEnabled,
							onCheckedChange: (checked) =>
								GeneralSettingsSectionMessage.ToggledStoredSetting({
									setting: 'streamingRenderingEnabled',
									checked,
								}),
						}),
					),
				),

				h.div.class('space-y-2').children(
					Label(h, { class: 'text-sm font-medium' }).children('Session Costs'),
					h.div.class('flex items-center justify-between gap-4').children(
						h.p
							.class('text-sm text-muted-foreground')
							.children('Show session costs in the status bar next to the context gauge.'),
						Switch(h, {
							checked: settings.showSessionCosts,
							onCheckedChange: (checked) =>
								GeneralSettingsSectionMessage.ToggledStoredSetting({
									setting: 'showSessionCosts',
									checked,
								}),
						}),
					),
				),

				h.div.class('space-y-2').children(
					Label(h, { class: 'text-sm font-medium' })
						.attr('for', 'context-window-warning')
						.children('Context window warning'),
					h.div.class('flex items-center justify-between gap-4').children(
						h.p
							.class('text-sm text-muted-foreground')
							.children("Warn in the status bar when a session's context window is filling up."),
						Switch(h, {
							checked: settings.contextWarningEnabled,
							onCheckedChange: (checked) =>
								GeneralSettingsSectionMessage.ToggledStoredSetting({
									setting: 'contextWarningEnabled',
									checked,
								}),
						}).attr('id', 'context-window-warning'),
					),
				),

				h.div.class('space-y-2').children(
					Label(h, { class: 'text-sm font-medium' }).children('Notification Sounds'),
					h.div.class('flex items-center justify-between gap-4').children(
						h.p
							.class('text-sm text-muted-foreground')
							.children('Play a sound when a session needs your input or approval.'),
						Switch(h, {
							checked: settings.notificationSoundsEnabled,
							onCheckedChange: (checked) =>
								GeneralSettingsSectionMessage.ToggledNotificationSounds({ checked }),
						}),
					),
					settings.notificationSoundsEnabled
						? h.div.class('flex items-center gap-3 pt-1').children(
								h.span.class('text-xs text-muted-foreground w-10').children('Volume'),
								h.input
									.attrs({
										'aria-label': 'Notification volume',
										type: 'range',
										min: '0',
										max: '1',
										step: '0.05',
									})
									.value(String(settings.notificationVolume))
									.class(
										'h-1 flex-1 appearance-none rounded-none bg-muted cursor-pointer accent-primary [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:rounded-none [&::-webkit-slider-thumb]:bg-primary',
									)
									.on('input', ({ value }) =>
										GeneralSettingsSectionMessage.ChangedNotificationVolume({
											volume: Number.parseFloat(value),
										}),
									)
									.on('mouseup', () => GeneralSettingsSectionMessage.ReleasedNotificationVolume()),
								h.span
									.class('text-xs text-muted-foreground font-mono w-8 text-right')
									.children(`${volumePercent}%`),
							)
						: undefined,
				),

				h.div.class('space-y-2').children(
					Label(h, { class: 'text-sm font-medium' }).children('Split Diff View'),
					h.div.class('flex items-center justify-between gap-4').children(
						h.p
							.class('text-sm text-muted-foreground')
							.children('Show code diffs in a side-by-side split view instead of inline.'),
						Switch(h, {
							checked: settings.diffStyle === 'split',
							onCheckedChange: (checked) => GeneralSettingsSectionMessage.ToggledSplitDiff({ checked }),
						}),
					),
				),

				isDesktop()
					? h.div.class('space-y-2').children(
							Label(h, { class: 'text-sm font-medium' }).children('Zoom Level'),
							h.div.class('flex items-center justify-between gap-4').children(
								h.p.class('text-sm text-muted-foreground').children('Adjust the interface zoom level.'),
								h.div.class('flex items-center gap-2').children(
									Button(h, { variant: 'outline', size: 'icon', class: 'h-7 w-7' })
										.on('click', GeneralSettingsSectionMessage.ClickedDecreaseZoom())
										.disabled(settings.zoomLevel <= MIN_ZOOM_LEVEL)
										.attr('aria-label', 'Decrease zoom')
										.children(Icon(h, 'Minus', Minus, { class: 'h-3 w-3' })),
									Tooltip(h, {
										key: 'reset-zoom',
										props: {},
										view: (tooltip) =>
											TooltipTrigger(
												tooltip,
												h.button
													.attr('type', 'button')
													.class(
														'text-sm font-mono w-12 text-center cursor-pointer hover:text-muted-foreground',
													)
													.on('click', GeneralSettingsSectionMessage.ClickedResetZoom()),
											).children(
												`${Math.round(settings.zoomLevel * 100)}%`,
												TooltipContent(h, tooltip, {
													children: [h.p.children('Reset to 100%')],
												}),
											),
									}),
									Button(h, { variant: 'outline', size: 'icon', class: 'h-7 w-7' })
										.on('click', GeneralSettingsSectionMessage.ClickedIncreaseZoom())
										.disabled(settings.zoomLevel >= MAX_ZOOM_LEVEL)
										.attr('aria-label', 'Increase zoom')
										.children(Icon(h, 'Plus', Plus, { class: 'h-3 w-3' })),
									Tooltip(h, {
										key: 'zoom-scroll-lock',
										props: {},
										view: (tooltip) =>
											TooltipTrigger(
												tooltip,
												Button(h, { variant: 'ghost', size: 'icon', class: 'h-7 w-7' })
													.on(
														'click',
														GeneralSettingsSectionMessage.ClickedToggleZoomScrollLock(),
													)
													.attr(
														'aria-label',
														settings.zoomScrollLockEnabled
															? 'Allow scroll zoom'
															: 'Disable scroll-zoom',
													),
											).children(
												settings.zoomScrollLockEnabled
													? Icon(h, 'Lock', Lock, { class: 'h-3 w-3' })
													: Icon(h, 'LockOpen', LockOpen, { class: 'h-3 w-3' }),
												TooltipContent(h, tooltip, {
													children: [
														h.p.children(
															settings.zoomScrollLockEnabled
																? 'Allow scroll zoom'
																: 'Disable scroll-zoom',
														),
													],
												}),
											),
									}),
								),
							),
						)
					: undefined,
			),
		)
	},
})
