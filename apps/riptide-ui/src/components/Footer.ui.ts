import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { ThemeSelector } from '@humanlayer/ui/components/theme-selector.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { storeStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import {
	Clock3,
	Crosshair,
	Download,
	LoaderCircle,
	MessageCircle,
	Settings,
	TriangleAlert,
	WifiOff,
	type IconNode,
} from 'lucide'

import { BillingFooterIndicators } from '@/components/BillingFooterIndicators.ui'
import { CodingAgentSetupDialog } from '@/components/CodingAgentSetupDialog.ui'
import { DebugInfoModal } from '@/components/DebugInfoModal.ui'
import { OrganizationSwitcher } from '@/components/OrganizationSwitcher.ui'
import { DEFAULT_SETTINGS_SECTION, SETTINGS_SECTION_PATHS } from '@/components/settings/settings-sections'
import { hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import { navigate } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { useDiagnosticStore } from '@/hooks/stores/diagnosticStore'
import { useHotkeyHelpStore } from '@/hooks/stores/hotkeyHelpStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import type { AvailableUpdate } from '@/hooks/use-update'
import { readCachedAppVersion } from '@/hooks/useAppVersion'
import { appVersionStream } from '@/hooks/useAppVersion.ui'
import { isSyncingStream } from '@/hooks/useIsSyncing.ui'
import { networkStatusStream, readNetworkStatus } from '@/hooks/useNetworkStatus.ui'
import { artifactSidePanelTrace } from '@/lib/artifact-side-panel-trace'
import { buildConfig, buildDisplayLabel } from '@/lib/config'
import { isElectron, isTauri } from '@/lib/utils'
import { tracker } from '@/services/tracker'

type SyncForceMode = 'auto' | 'electric' | 'query'

const TracePhase = Schema.Literals([
	'idle',
	'capturing',
	'saving',
	'ready-download',
	'download-requested',
	'saved',
	'error',
])
type TracePhase = typeof TracePhase.Type

const NetworkStatus = Schema.Literals(['online', 'offline'])

const SyncForceModeSchema = Schema.Literals(['auto', 'electric', 'query'])

// Where the sync mode's `secondary` legacy value and anything unknown count as `auto`: the footer only compares with `query`.
const syncForceModeOf = (mode: string): SyncForceMode => (mode === 'query' || mode === 'electric' ? mode : 'auto')

export const FooterProps = Schema.Struct({
	// `useUpdate().update` and `.isDownloading`: the update provider owns them, so the caller reads them.
	update: opaque<AvailableUpdate | null>(),
	isDownloading: Schema.Boolean,
})

// `setUpdateModalOpen(true)` of `useUpdate()`.
export const FooterEvents = UiSchema.TaggedEnum({ RequestedOpenUpdateModal: {} })

const FooterMessage = UiSchema.TaggedEnum({
	ChangedDiagnosticTrace: { enabled: Schema.Boolean },
	ChangedTracePhase: { phase: TracePhase },
	ChangedSyncing: { isSyncing: Schema.Boolean },
	ChangedNetworkStatus: { status: NetworkStatus },
	ChangedOfflineCount: { count: Schema.Number },
	ChangedQueryCount: { count: Schema.Number },
	ChangedSyncForceMode: { mode: SyncForceModeSchema },
	ChangedAppVersion: { version: Schema.NullOr(Schema.String) },
	RequestedOpenOrganizationSwitcher: {},
	RequestedCloseOrganizationSwitcher: {},
	ChangedThemeSelectorOpen: { open: Schema.Boolean },
	ClickedUpdate: {},
	ClickedSyncStatus: {},
	ClickedHotkeys: {},
	ClickedMarkTrace: {},
	ClickedSettings: {},
})

const settingsPath = (section: keyof typeof SETTINGS_SECTION_PATHS | undefined) =>
	SETTINGS_SECTION_PATHS[section ?? DEFAULT_SETTINGS_SECTION]

// `navigateToSettings(navigate, 'sync')`.
const GoToSyncSettings = Command.make('app/footer/GoToSyncSettings', {}, () =>
	navigate({ to: settingsPath('sync') }).pipe(Effect.as(Component.noop)),
)

// `navigateToSettings(navigate)`.
const GoToSettings = Command.make('app/footer/GoToSettings', {}, () =>
	navigate({ to: settingsPath(undefined) }).pipe(Effect.as(Component.noop)),
)

const OpenHotkeyHelp = Command.make('app/footer/OpenHotkeyHelp', {}, () =>
	Effect.sync(() => {
		useHotkeyHelpStore.getState().open()
		return Component.noop
	}),
)

const MarkArtifactTrace = Command.make('app/footer/MarkArtifactTrace', {}, () =>
	Effect.sync(() => {
		artifactSidePanelTrace.mark()
		return Component.noop
	}),
)

// "degraded" = using query fallback but not fully offline.
const degradedCountOf = (input: { syncForceMode: SyncForceMode; queryCount: number; offlineCount: number }): number =>
	input.syncForceMode === 'query' ? 0 : input.queryCount - input.offlineCount

const queryCountNow = () => Object.values(tracker.getAllModes()).filter((mode) => mode === 'query').length

const desktopHostOf = (): 'Electron' | 'Tauri' | null => {
	if (isElectron()) {
		return 'Electron'
	}
	if (isTauri()) {
		return 'Tauri'
	}
	return null
}

interface TraceFeedback {
	readonly label: string
	readonly icon: { readonly name: string; readonly node: IconNode; readonly class: string }
}

const traceFeedbackOf = (phase: TracePhase): TraceFeedback => {
	switch (phase) {
		case 'capturing':
			return {
				label: 'Flicker marked; capturing five more seconds',
				icon: { name: 'Clock3', node: Clock3, class: 'w-3 h-3' },
			}
		case 'saving':
			return {
				label: 'Saving artifact panel trace',
				icon: { name: 'LoaderCircle', node: LoaderCircle, class: 'w-3 h-3 animate-spin' },
			}
		case 'ready-download':
			return {
				label: 'Trace ready for browser download',
				icon: { name: 'Download', node: Download, class: 'w-3 h-3' },
			}
		case 'download-requested':
			return {
				label: 'Browser trace download requested',
				icon: { name: 'Download', node: Download, class: 'w-3 h-3' },
			}
		default:
			return {
				label: 'Mark artifact panel flicker',
				icon: { name: 'Crosshair', node: Crosshair, class: 'w-3 h-3' },
			}
	}
}

const ICON_BUTTON_CLASS =
	'cursor-pointer px-1.5 py-0.5 text-xs font-mono border border-border bg-background text-foreground hover:bg-accent/10 transition-colors focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:outline-none'

const UPDATE_BUTTON_CLASS =
	'update-flasher flex items-center gap-1 px-1.5 py-0.5 text-xs font-mono border cursor-pointer transition-colors border-[var(--terminal-success)] text-[var(--terminal-success)] hover:bg-[var(--terminal-success)]/10 animate-pulse'

const SYNC_OFFLINE_CLASS = 'border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/20'

const SYNC_DEGRADED_CLASS =
	'border-yellow-500/30 bg-yellow-500/10 text-yellow-600 dark:text-yellow-500 hover:bg-yellow-500/20'

// The footer bar: the build label and sync, update and network indicators on the left, the hotkeys guide in the middle, and
// the organization switcher, settings, feedback and theme controls on the right.
// Draw it as `Footer(h, { props: { update, isDownloading }, onEmit: { RequestedOpenUpdateModal: () => msg } })`.
export const Footer = Html.component({
	name: 'Footer',
	props: FooterProps,
	model: Schema.Struct({
		isOrgSwitcherOpen: Schema.Boolean,
		themeSelectorOpen: Schema.Boolean,
		traceEnabled: Schema.Boolean,
		tracePhase: TracePhase,
		isSyncing: Schema.Boolean,
		networkStatus: NetworkStatus,
		// Collections where both sync paths are failing (offline).
		offlineCount: Schema.Number,
		// Collections using the query fallback, offline ones included.
		queryCount: Schema.Number,
		syncForceMode: SyncForceModeSchema,
		appVersion: Schema.NullOr(Schema.String),
	}),
	message: FooterMessage,
	events: FooterEvents,
	restore: false,
}).make({
	init: () => ({
		isOrgSwitcherOpen: false,
		themeSelectorOpen: false,
		traceEnabled: useDiagnosticStore.getState().artifactSidePanelTraceEnabled,
		tracePhase: artifactSidePanelTrace.status().output.phase,
		isSyncing: false,
		networkStatus: readNetworkStatus(),
		offlineCount: tracker.getOfflineCollections().length,
		queryCount: queryCountNow(),
		syncForceMode: syncForceModeOf(useSettingsStore.getState().syncForceMode),
		appVersion: readCachedAppVersion(),
	}),
	update: {
		ChangedDiagnosticTrace: ($, { enabled }) => $.evolve({ traceEnabled: enabled }),
		ChangedTracePhase: ($, { phase }) => $.evolve({ tracePhase: phase }),
		ChangedSyncing: ($, { isSyncing }) => $.evolve({ isSyncing }),
		ChangedNetworkStatus: ($, { status }) => $.evolve({ networkStatus: status }),
		ChangedOfflineCount: ($, { count }) => $.evolve({ offlineCount: count }),
		ChangedQueryCount: ($, { count }) => $.evolve({ queryCount: count }),
		ChangedSyncForceMode: ($, { mode }) => $.evolve({ syncForceMode: mode }),
		ChangedAppVersion: ($, { version }) => $.evolve({ appVersion: version }),
		RequestedOpenOrganizationSwitcher: ($) => $.evolve({ isOrgSwitcherOpen: true }),
		RequestedCloseOrganizationSwitcher: ($) => $.evolve({ isOrgSwitcherOpen: false }),
		ChangedThemeSelectorOpen: ($, { open }) => $.evolve({ themeSelectorOpen: open }),
		ClickedUpdate: ($) => $.emit(FooterEvents.RequestedOpenUpdateModal()),
		ClickedSyncStatus: ($) => $.evolve({}).run(GoToSyncSettings.make({})),
		ClickedHotkeys: ($) => $.evolve({}).run(OpenHotkeyHelp.make({})),
		ClickedMarkTrace: ($) => $.evolve({}).run(MarkArtifactTrace.make({})),
		ClickedSettings: ($) => $.evolve({}).run(GoToSettings.make({})),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'diagnostic-trace',
			zustandStream(useDiagnosticStore, (state) => state.artifactSidePanelTraceEnabled).pipe(
				Stream.map((enabled) => FooterMessage.ChangedDiagnosticTrace({ enabled })),
			),
		),
		Subscription.make(
			'trace-phase',
			storeStream({
				subscribe: (changed) => artifactSidePanelTrace.subscribe(changed),
				read: () => artifactSidePanelTrace.status().output.phase,
			}).pipe(Stream.map((phase) => FooterMessage.ChangedTracePhase({ phase }))),
		),
		Subscription.make(
			'syncing',
			isSyncingStream().pipe(Stream.map((isSyncing) => FooterMessage.ChangedSyncing({ isSyncing }))),
		),
		Subscription.make(
			'network-status',
			networkStatusStream().pipe(Stream.map((status) => FooterMessage.ChangedNetworkStatus({ status }))),
		),
		Subscription.make(
			'offline-collections',
			storeStream({
				subscribe: (changed) => tracker.onOfflineChange(() => changed()),
				read: () => tracker.getOfflineCollections().length,
			}).pipe(Stream.map((count) => FooterMessage.ChangedOfflineCount({ count }))),
		),
		Subscription.make(
			'query-collections',
			storeStream({
				subscribe: (changed) => tracker.onChange(() => changed()),
				read: queryCountNow,
			}).pipe(Stream.map((count) => FooterMessage.ChangedQueryCount({ count }))),
		),
		Subscription.make(
			'sync-force-mode',
			zustandStream(useSettingsStore, (state) => state.syncForceMode).pipe(
				Stream.map((mode) => FooterMessage.ChangedSyncForceMode({ mode: syncForceModeOf(mode) })),
			),
		),
		Subscription.make(
			'app-version',
			appVersionStream().pipe(Stream.map((version) => FooterMessage.ChangedAppVersion({ version }))),
		),
		// <HotkeyScopeBoundary scope={THEME_SELECTOR} isActive={themeSelectorOpen}>
		model.themeSelectorOpen &&
			Subscription.make(
				'theme-selector-scope',
				hotkeyScopeStream({ scope: HOTKEY_SCOPES.THEME_SELECTOR, componentName: 'ThemeSelector' }),
			),
	],
	view: (h, model) => {
		const { update, isDownloading } = h.props
		const { offlineCount } = model
		const degradedCount = degradedCountOf({
			syncForceMode: model.syncForceMode,
			queryCount: model.queryCount,
			offlineCount,
		})
		const desktopHost = desktopHostOf()
		const isMac = typeof navigator !== 'undefined' && navigator.platform.includes('Mac')
		const traceFeedback = traceFeedbackOf(model.tracePhase)

		const buildLabel = buildConfig.devstackId
			? `${buildDisplayLabel()}${desktopHost ? ` [${desktopHost}]` : ''}`
			: `HumanLayer ${buildDisplayLabel()}`
		const versionLabel = !buildConfig.devstackId && model.appVersion ? ` ${model.appVersion}` : ''

		return h.footer
			.class(
				'relative z-10 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center px-3 bg-secondary text-xs mt-auto',
			)
			.children(
				h.div
					.attr('id', 'left')
					.class(
						'flex min-w-0 flex-row items-center gap-2 overflow-hidden text-muted-foreground uppercase font-mono',
					)
					.children(
						buildLabel,
						versionLabel === '' ? undefined : versionLabel,
						BillingFooterIndicators(h, { props: {} }),
						model.isSyncing &&
							SyncGridAnimation(h, {
								variant: 'snake',
								size: 'xs',
								speed: 120,
								class: 'text-muted-foreground',
							}),
						update !== null &&
							Tooltip(h, {
								key: 'update',
								props: {},
								view: (tooltip) =>
									TooltipTrigger(
										tooltip,
										h.button
											.attr('type', 'button')
											.on('click', FooterMessage.ClickedUpdate())
											.class(UPDATE_BUTTON_CLASS),
									).children(
										isDownloading
											? SyncGridAnimation(h, { variant: 'snake', size: 'xs', speed: 120 })
											: Icon(h, 'Download', Download, { class: 'h-3 w-3' }),
										'UPDATE',
										TooltipContent(h, tooltip, {
											children: [`Version ${update.version} available (click to update)`],
										}),
									),
							}),
						(degradedCount > 0 || offlineCount > 0) &&
							Tooltip(h, {
								key: 'sync-status',
								props: {},
								view: (tooltip) =>
									TooltipTrigger(
										tooltip,
										h.button
											.attr('type', 'button')
											.on('click', FooterMessage.ClickedSyncStatus())
											.class(
												`flex items-center gap-1 px-1.5 py-0.5 text-xs font-mono border transition-colors cursor-pointer ${
													offlineCount > 0 ? SYNC_OFFLINE_CLASS : SYNC_DEGRADED_CLASS
												}`,
											),
									).children(
										Icon(h, 'TriangleAlert', TriangleAlert, { class: 'w-3 h-3' }),
										offlineCount > 0 ? 'Sync Offline' : `Sync Degraded (${degradedCount})`,
										TooltipContent(h, tooltip, {
											children: [
												offlineCount > 0 && 'Sync Offline',
												offlineCount > 0 && degradedCount > 0 && ', ',
												degradedCount > 0 && `Sync Degraded (${degradedCount})`,
												' — click to view',
											],
										}),
									),
							}),
						model.networkStatus === 'offline' &&
							Tooltip(h, {
								key: 'network',
								props: {},
								view: (tooltip) =>
									TooltipSpanTrigger(
										tooltip,
										h.span.class(
											'flex items-center gap-1 px-1.5 py-0.5 text-xs font-mono border border-destructive/30 bg-destructive/10 text-destructive',
										),
									).children(
										Icon(h, 'WifiOff', WifiOff, { class: 'w-3 h-3' }),
										'network offline',
										TooltipContent(h, tooltip, { children: ['No internet connection detected'] }),
									),
							}),
					),
				h.div
					.attr('id', 'center')
					.class('justify-self-center')
					.children(
						h.button
							.attrs({ type: 'button', 'aria-label': 'Open hotkeys guide' })
							.on('click', FooterMessage.ClickedHotkeys())
							.class(
								'flex cursor-pointer items-center gap-1 px-1.5 py-0.5 text-xs font-mono text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:outline-none',
							)
							.children(KeyboardShortcut(h, { size: 'xs' }).children('⇧+?'), h.span.children('Hotkeys')),
					),
				h.div
					.attr('id', 'right')
					.class('flex flex-row items-center justify-self-end gap-2')
					.children(
						OrganizationSwitcher(h, {
							props: { isOpen: model.isOrgSwitcherOpen },
							onEmit: {
								RequestedOpen: () => FooterMessage.RequestedOpenOrganizationSwitcher(),
								RequestedClose: () => FooterMessage.RequestedCloseOrganizationSwitcher(),
							},
						}),
						import.meta.env.DEV && DebugInfoModal(h, { props: {} }),
						model.traceEnabled &&
							Tooltip(h, {
								key: 'trace',
								props: {},
								view: (tooltip) =>
									TooltipTrigger(
										tooltip,
										h.button
											.attrs({ type: 'button', 'aria-label': traceFeedback.label })
											.on('click', FooterMessage.ClickedMarkTrace())
											.class(ICON_BUTTON_CLASS),
									).children(
										Icon(h, traceFeedback.icon.name, traceFeedback.icon.node, {
											class: traceFeedback.icon.class,
										}),
										TooltipContent(h, tooltip, { children: [traceFeedback.label] }),
									),
							}),
						Tooltip(h, {
							key: 'settings',
							props: {},
							view: (tooltip) =>
								TooltipTrigger(
									tooltip,
									h.button
										.attrs({ type: 'button', 'aria-label': 'Settings' })
										.on('click', FooterMessage.ClickedSettings())
										.class(ICON_BUTTON_CLASS),
								).children(
									Icon(h, 'Settings', Settings, { class: 'w-3 h-3' }),
									TooltipContent(h, tooltip, {
										children: [
											h.p
												.class('flex items-center gap-1')
												.children(
													h.span.children('Settings'),
													KeyboardShortcut(h, { size: 'xs' }).children(
														isMac ? '⌘+,' : 'Ctrl+,',
													),
												),
										],
									}),
								),
						}),
						Tooltip(h, {
							key: 'feedback',
							props: {},
							view: (tooltip) =>
								TooltipTrigger(
									tooltip,
									h.a
										.attrs({
											href: 'https://github.com/humanlayer/humanlayer/issues/new/choose',
											target: '_blank',
											rel: 'noopener noreferrer',
											'aria-label': 'Send Feedback',
										})
										.class(
											'px-1.5 py-0.5 text-xs font-mono border border-border bg-background text-foreground hover:bg-accent/10 transition-colors focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:outline-none',
										),
								).children(
									Icon(h, 'MessageCircle', MessageCircle, { class: 'w-3 h-3' }),
									TooltipContent(h, tooltip, { children: ['Send Feedback'] }),
								),
						}),
						ThemeSelector(h, {
							props: {
								enableHotkeys: true,
								hotkeyScope: HOTKEY_SCOPES.THEME_SELECTOR,
								showTooltip: true,
							},
							onEmit: { OpenChanged: ({ open }) => FooterMessage.ChangedThemeSelectorOpen({ open }) },
						}),
					),
				CodingAgentSetupDialog(h, { props: {} }),
			)
	},
})
