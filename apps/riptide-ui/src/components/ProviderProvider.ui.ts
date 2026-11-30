import { Command, Component, Subscription, UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { DiffStyle } from '@humanlayer/ui/components/diff-style-provider'
import { DiffStyleProvider } from '@humanlayer/ui/components/diff-style-provider.ui'
import type { Theme } from '@humanlayer/ui/components/theme-provider'
import { ThemeProvider } from '@humanlayer/ui/components/theme-provider.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { ArtifactSharingDialogHost } from '@/components/artifact-sharing/ArtifactSharingDialogHost.ui'
import { DaemonUpdateNoticeHandler } from '@/components/DaemonUpdateNoticeHandler.ui'
import { DeepLinkHandler } from '@/components/DeepLinkHandler.ui'
import { WiredDiffWorkerPoolProvider } from '@/components/diffs/WiredDiffWorkerPoolProvider.ui'
import { FocusDebugHud } from '@/components/FocusDebugHud.ui'
import { FocusSourceHandler } from '@/components/FocusSourceHandler.ui'
import { GlobalHotkeys } from '@/components/GlobalHotkeys.ui'
import {
	HorizontalTabsProvider,
	HorizontalTabsProviderMessage,
} from '@/components/horizontal-tabs/HorizontalTabsProvider.ui'
import { HotkeyScopeDebugger } from '@/components/HotkeyScopeDebugger.ui'
import { PreloadServiceProvider } from '@/components/providers/PreloadServiceProvider.ui'
import { SyncProvider } from '@/components/providers/SyncProvider.ui'
import { ReadyForInputNotificationHandler } from '@/components/ReadyForInputNotificationHandler.ui'
import { RootScopeHotkeysProvider } from '@/components/RootScopeHotkeysProvider.ui'
import { SettingsSyncHandler } from '@/components/SettingsSyncHandler.ui'
import { TaskDiffReviewMarksPruner } from '@/components/TaskDiffReviewMarksPruner.ui'
import { UndoNotificationHandler } from '@/components/UndoNotificationHandler.ui'
import { UnreadSessionsTracker } from '@/components/UnreadSessionsTracker.ui'
import { UpdateCheckHandler } from '@/components/UpdateCheckHandler.ui'
import { UpdateDetailsDialog } from '@/components/UpdateDetailsDialog.ui'
import { WindowStateHandler } from '@/components/WindowStateHandler.ui'
import { ZoomHandler } from '@/components/ZoomHandler.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { HotkeyScopesProvider } from '@/effect-ui/hotkey-scopes.ui'
import { RenderProp } from '@/effect-ui/render'
import { pathnameStream, readRouter } from '@/effect-ui/router.ui'
import { useAgentConnectionsStore } from '@/hooks/stores/agentConnectionsStore'
import { useLocalDaemonLaunchStore } from '@/hooks/stores/localDaemonLaunchStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import {
	applySavedDaemonPolicy,
	daemonLifecycleStream,
	daemonStartStream,
	type DaemonStartInput,
	shouldStartDaemon,
} from '@/hooks/use-daemon-manager.ui'
import { minimalistLayoutOf, minimalistLayoutStream, windowThemeReporter } from '@/hooks/use-minimalist-layout.ui'
import { UpdateProvider, UpdateProviderMessage } from '@/hooks/use-update.ui'
import { PostHogHandler } from '@/integrations/posthog/PostHogHandler.ui'
import { AuthProvider } from '@/integrations/workos/AuthProvider.ui'
import { providerModeForPath } from '@/lib/auth-routing'
import { isDesktop } from '@/lib/utils'

// The effect of `useDaemonManager()`'s first `useMountEffect`: it runs before the startup Subscription starts.
const ApplySavedDaemonPolicy = Command.make('app/provider/ApplySavedDaemonPolicy', { args: {} }, () =>
	applySavedDaemonPolicy.pipe(Effect.as(Component.noop)),
)

// `setDiffStyle` of the settings store, as `DiffStyleProvider`'s `onDiffStyleChange`.
const ChangeDiffStyle = Command.make(
	'app/provider/ChangeDiffStyle',
	{ args: { diffStyle: opaque<DiffStyle>() } },
	({ diffStyle }) =>
		Effect.sync(() => {
			useSettingsStore.getState().setDiffStyle(diffStyle)
		}).pipe(Effect.as(Component.noop)),
)

// `onThemeChange={reportWindowTheme}`: the window follows the standard theme, never the minimalist frame's.
const ReportWindowTheme = Command.make(
	'app/provider/ReportWindowTheme',
	{ args: { theme: opaque<Theme>(), minimalist: Schema.Boolean } },
	({ theme, minimalist }) =>
		Effect.tryPromise(async () => windowThemeReporter(minimalist)?.(theme)).pipe(
			Effect.ignore,
			Effect.as(Component.noop),
		),
)

const AuthenticatedProvidersBodyMessage = UiSchema.TaggedEnum({
	RequestedOpenIncomingDestination: { href: Schema.String },
	RequestedSelectAdjacentTab: { direction: Schema.Literals([-1, 1]) },
	RequestedCreateTasksTab: {},
	RequestedSelectTab: { tabId: Schema.String },
	RequestedCloseTab: { tabId: Schema.String },
	RequestedOpenUpdateModal: {},
})

// What sits inside every provider of the signed-in tree: the app-wide handlers, then the app. It reads the horizontal tabs and
// the update state the providers above own, hands them to the handlers as props, and sends the handlers' requests back,
// as `useHorizontalTabs()` and `useUpdate()` did for them. React drew a fragment: this draws a `contents` box around it,
// because a component's view is one node. `PublishAppBridge` is not drawn: each provider publishes its own value.
const AuthenticatedProvidersBody = Html.component({
	name: 'AuthenticatedProvidersBody',
	props: Schema.Struct({ minimalist: Schema.Boolean, children: RenderProp }),
	model: Schema.Struct({}),
	message: AuthenticatedProvidersBodyMessage,
	reads: { tabs: HorizontalTabsProvider, updates: UpdateProvider },
	restore: false,
}).make({
	init: () => ({}),
	update: {
		RequestedOpenIncomingDestination: ($, { href }) =>
			$.send(HorizontalTabsProvider, HorizontalTabsProviderMessage.RequestedOpenIncomingDestination({ href })),
		RequestedSelectAdjacentTab: ($, { direction }) =>
			$.send(HorizontalTabsProvider, HorizontalTabsProviderMessage.RequestedSelectAdjacentTab({ direction })),
		RequestedCreateTasksTab: ($) =>
			$.send(HorizontalTabsProvider, HorizontalTabsProviderMessage.RequestedCreateTasksTab()),
		RequestedSelectTab: ($, { tabId }) =>
			$.send(HorizontalTabsProvider, HorizontalTabsProviderMessage.RequestedSelectTab({ tabId })),
		RequestedCloseTab: ($, { tabId }) =>
			$.send(HorizontalTabsProvider, HorizontalTabsProviderMessage.RequestedCloseTab({ tabId })),
		RequestedOpenUpdateModal: ($) =>
			$.send(UpdateProvider, UpdateProviderMessage.RequestedUpdateModalOpen({ open: true })),
	},
	view: (h) => {
		const { minimalist } = h.props
		const { tabs, updates } = h.reads
		const Msg = AuthenticatedProvidersBodyMessage
		return h.div.class('contents').children(
			DeepLinkHandler(h, {
				props: { areHorizontalTabsAvailable: tabs.isAvailable },
				onEmit: {
					RequestedOpenIncomingDestination: ({ href }) => Msg.RequestedOpenIncomingDestination({ href }),
				},
			}),
			!minimalist &&
				RootScopeHotkeysProvider(h, {
					props: {
						isAvailable: tabs.isAvailable,
						selectedTabId: tabs.selectedTabId,
						tabIds: tabs.tabs.map((tab) => tab.id),
					},
					onEmit: {
						RequestedCreateTasksTab: () => Msg.RequestedCreateTasksTab(),
						RequestedSelectTab: ({ tabId }) => Msg.RequestedSelectTab({ tabId }),
						RequestedCloseTab: ({ tabId }) => Msg.RequestedCloseTab({ tabId }),
					},
				}),
			FocusSourceHandler(h, {}),
			!minimalist &&
				GlobalHotkeys(h, {
					props: { horizontalTabsAvailable: tabs.isAvailable },
					onEmit: {
						RequestedSelectAdjacentTab: ({ direction }) => Msg.RequestedSelectAdjacentTab({ direction }),
					},
				}),
			// The minimalist UI never toasts session events; its sidebar dots and OS notifications cover them.
			!minimalist && ReadyForInputNotificationHandler(h, { props: {} }),
			UnreadSessionsTracker(h, { props: {} }),
			TaskDiffReviewMarksPruner(h, { props: {} }),
			UndoNotificationHandler(h, { props: {} }),
			SettingsSyncHandler(h, { props: {} }),
			PostHogHandler(h, { props: {} }),
			WindowStateHandler(h, { props: {} }),
			ZoomHandler(h, { props: {} }),
			// The minimalist frame has its own update toast, dialog and daemon notice.
			!minimalist &&
				UpdateCheckHandler(h, {
					props: { version: updates.update?.version ?? null, urgency: updates.urgency },
					onEmit: { RequestedOpenUpdateModal: () => Msg.RequestedOpenUpdateModal() },
				}),
			!minimalist && DaemonUpdateNoticeHandler(h, { props: {} }),
			!minimalist && UpdateDetailsDialog(h, { props: {} }),
			ArtifactSharingDialogHost(h, { props: {} }),
			// The app is declared here, with this view's `h`, so its readers find the owners above.
			WiredDiffWorkerPoolProvider(h, { slots: { children: h.props.children(h) } }),
			import.meta.env.DEV && FocusDebugHud(h, { props: {} }),
			HotkeyScopeDebugger(h, { props: {} }),
		)
	},
})

const AuthenticatedProvidersMessage = UiSchema.TaggedEnum({
	ChangedDiffStyle: { diffStyle: opaque<DiffStyle>() },
	ChangedLocalDaemonEnabled: { enabled: Schema.Boolean },
	ChangedSyncForceMode: { syncForceMode: opaque<DaemonStartInput['syncForceMode']>() },
	ChangedVerifiedClaudePath: { verifiedClaudePath: Schema.NullOr(Schema.String) },
	ChangedLaunchAttempt: { launchAttempt: Schema.Number },
	ChangedAuth: {
		userId: Schema.NullOr(Schema.String),
		organizationId: Schema.NullOr(Schema.String),
		isAuthLoading: Schema.Boolean,
	},
	RequestedChangeDiffStyle: { diffStyle: opaque<DiffStyle>() },
})

const AuthenticatedProvidersModel = Schema.Struct({
	diffStyle: opaque<DiffStyle>(),
	localDaemonEnabled: Schema.Boolean,
	syncForceMode: opaque<DaemonStartInput['syncForceMode']>(),
	verifiedClaudePath: Schema.NullOr(Schema.String),
	launchAttempt: Schema.Number,
	userId: Schema.NullOr(Schema.String),
	organizationId: Schema.NullOr(Schema.String),
	isAuthLoading: Schema.Boolean,
})

// The signed-in providers, outermost first: sync, the horizontal tabs (nothing is drawn until they are restored), the
// preload service, the diff style, the update state and the hotkey scopes (`HotkeyScopesProvider` owns them, as
// `HotkeysProvider` did). It also runs `useDaemonManager()`, whose effects are a Command and Subscriptions of its own.
const AuthenticatedProviders = Html.component({
	name: 'AuthenticatedProviders',
	props: Schema.Struct({ minimalist: Schema.Boolean, children: RenderProp }),
	model: AuthenticatedProvidersModel,
	message: AuthenticatedProvidersMessage,
	restore: false,
}).make({
	init: ($) => {
		const settings = useSettingsStore.getState()
		const { user, organizationId, isLoading } = readBridge(AuthBridge)
		return $.set({
			diffStyle: settings.diffStyle,
			localDaemonEnabled: settings.localDaemonEnabled,
			syncForceMode: settings.syncForceMode,
			verifiedClaudePath: useAgentConnectionsStore.getState().lastVerifiedClaudePath,
			launchAttempt: useLocalDaemonLaunchStore.getState().launchAttempt,
			userId: user?.id ?? null,
			organizationId: organizationId ?? null,
			isAuthLoading: isLoading,
		}).run(ApplySavedDaemonPolicy.make({}))
	},
	update: {
		ChangedDiffStyle: ($, { diffStyle }) => $.evolve({ diffStyle }),
		ChangedLocalDaemonEnabled: ($, { enabled }) => $.evolve({ localDaemonEnabled: enabled }),
		ChangedSyncForceMode: ($, { syncForceMode }) => $.evolve({ syncForceMode }),
		ChangedVerifiedClaudePath: ($, { verifiedClaudePath }) => $.evolve({ verifiedClaudePath }),
		ChangedLaunchAttempt: ($, { launchAttempt }) => $.evolve({ launchAttempt }),
		ChangedAuth: ($, auth) => $.evolve(auth),
		RequestedChangeDiffStyle: ($, { diffStyle }) => $.run(ChangeDiffStyle.make({ diffStyle })),
	},
	subscriptions: ({ model }) => {
		const { userId, organizationId, localDaemonEnabled, isAuthLoading, syncForceMode, verifiedClaudePath } = model
		return [
			Subscription.make(
				'diff-style',
				zustandStream(useSettingsStore, (state) => state.diffStyle).pipe(
					Stream.map((diffStyle) => AuthenticatedProvidersMessage.ChangedDiffStyle({ diffStyle })),
				),
			),
			Subscription.make(
				'local-daemon-enabled',
				zustandStream(useSettingsStore, (state) => state.localDaemonEnabled).pipe(
					Stream.map((enabled) => AuthenticatedProvidersMessage.ChangedLocalDaemonEnabled({ enabled })),
				),
			),
			Subscription.make(
				'sync-force-mode',
				zustandStream(useSettingsStore, (state) => state.syncForceMode).pipe(
					Stream.map((mode) => AuthenticatedProvidersMessage.ChangedSyncForceMode({ syncForceMode: mode })),
				),
			),
			Subscription.make(
				'verified-claude-path',
				zustandStream(useAgentConnectionsStore, (state) => state.lastVerifiedClaudePath).pipe(
					Stream.map((path) =>
						AuthenticatedProvidersMessage.ChangedVerifiedClaudePath({ verifiedClaudePath: path }),
					),
				),
			),
			Subscription.make(
				'launch-attempt',
				zustandStream(useLocalDaemonLaunchStore, (state) => state.launchAttempt).pipe(
					Stream.map((launchAttempt) =>
						AuthenticatedProvidersMessage.ChangedLaunchAttempt({ launchAttempt }),
					),
				),
			),
			Subscription.make(
				'auth',
				bridgeStream(AuthBridge).pipe(
					Stream.map((auth) => ({
						userId: auth.user?.id ?? null,
						organizationId: auth.organizationId ?? null,
						isAuthLoading: auth.isLoading,
					})),
					Stream.changesWith(
						(left, right) =>
							left.userId === right.userId &&
							left.organizationId === right.organizationId &&
							left.isAuthLoading === right.isAuthLoading,
					),
					Stream.map((auth) => AuthenticatedProvidersMessage.ChangedAuth(auth)),
				),
			),
			// Listen for daemon-died events.
			isDesktop() && Subscription.make('daemon-lifecycle', daemonLifecycleStream()),
			// Start the daemon when the auth conditions are met. The Rust side is idempotent: a running daemon comes back as it is.
			userId !== null &&
				organizationId !== null &&
				shouldStartDaemon({ localDaemonEnabled, isAuthLoading, userId, organizationId }) &&
				Subscription.make(
					'daemon-start',
					[userId, organizationId, syncForceMode, verifiedClaudePath, model.launchAttempt],
					() => daemonStartStream({ userId, organizationId, syncForceMode, verifiedClaudePath }),
				),
		]
	},
	view: (h, model) =>
		SyncProvider(h, {
			slots: {
				children: HorizontalTabsProvider(h, {
					props: {},
					view: (horizontalTabsProvider) =>
						horizontalTabsProvider.ready
							? PreloadServiceProvider(h, {
									slots: {
										children: DiffStyleProvider(h, {
											props: { diffStyle: model.diffStyle },
											onEmit: {
												RequestedDiffStyle: ({ diffStyle }) =>
													AuthenticatedProvidersMessage.RequestedChangeDiffStyle({
														diffStyle,
													}),
											},
											view: () =>
												UpdateProvider(h, {
													props: {},
													view: () =>
														HotkeyScopesProvider(h, {
															props: {},
															view: () =>
																AuthenticatedProvidersBody(h, {
																	props: {
																		minimalist: h.props.minimalist,
																		children: h.props.children,
																	},
																}),
														}),
												}),
										}),
									},
								})
							: View.text(''),
				}),
			},
		}),
})

const ProviderProviderMessage = UiSchema.TaggedEnum({
	ChangedPathname: { pathname: Schema.String },
	ChangedMinimalist: { minimalist: Schema.Boolean },
	ReportedTheme: { theme: opaque<Theme>() },
})

/**
 * Every provider of the app, around the routed content. Draw it as `ProviderProvider(h, { props: { children: (h) => app } })`:
 * the app is a `Render` prop, drawn by the innermost provider's view so that its readers find the owners of shared state.
 * The shared artifact pages get the hotkey scopes alone, every other page the signed-in providers. It starts with
 * `AuthProvider` (the AuthKit client, the API client and `AuthEnforcer`), then the theme. Each provider publishes its own
 * value into the bridge: `PublishAppBridge` is not drawn.
 */
export const ProviderProvider = Html.component({
	name: 'ProviderProvider',
	props: Schema.Struct({ children: RenderProp }),
	model: Schema.Struct({ pathname: Schema.String, minimalist: Schema.Boolean }),
	message: ProviderProviderMessage,
	restore: false,
}).make({
	init: () => {
		const { location } = readRouter().state
		return {
			pathname: location.pathname,
			minimalist: minimalistLayoutOf(useSettingsStore.getState().minimalistUiEnabled, location),
		}
	},
	update: {
		ChangedPathname: ($, { pathname }) => $.evolve({ pathname }),
		ChangedMinimalist: ($, { minimalist }) => $.evolve({ minimalist }),
		ReportedTheme: ($, { theme }) => $.run(ReportWindowTheme.make({ theme, minimalist: $.model.minimalist })),
	},
	subscriptions: () => [
		Subscription.make(
			'pathname',
			pathnameStream().pipe(Stream.map((pathname) => ProviderProviderMessage.ChangedPathname({ pathname }))),
		),
		Subscription.make(
			'minimalist',
			minimalistLayoutStream().pipe(
				Stream.map((minimalist) => ProviderProviderMessage.ChangedMinimalist({ minimalist })),
			),
		),
	],
	view: (h, model) =>
		AuthProvider(h, {
			props: {},
			slots: {
				children: ThemeProvider(h, {
					props: {
						defaultTheme: 'rose-pine',
						storageKey: 'riptide-theme',
						reportsTheme: windowThemeReporter(model.minimalist) !== undefined,
					},
					onEmit: { ReportedTheme: ({ theme }) => ProviderProviderMessage.ReportedTheme({ theme }) },
					view: () =>
						providerModeForPath(model.pathname) === 'shared'
							? HotkeyScopesProvider(h, { props: {}, view: () => h.props.children(h) ?? h.text('') })
							: AuthenticatedProviders(h, {
									props: { minimalist: model.minimalist, children: h.props.children },
								}),
				}),
			},
		}),
})
