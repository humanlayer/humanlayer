import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import {
	focusMainAndReleaseSpatialDomFocus,
	focusRightPaneSurface,
	moveKeyboardFocusLeft,
	moveKeyboardFocusRight,
} from '@/components/keyboard-focus-transfer'
import { getRightPaneController } from '@/components/right-pane-controller'
import { DEFAULT_SETTINGS_SECTION, SETTINGS_SECTION_PATHS } from '@/components/settings/settings-sections'
import { appHotkeyStream } from '@/effect-ui/hotkeys.ui'
import { navigate, readRouter } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { useHotkeyHelpStore } from '@/hooks/stores/hotkeyHelpStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { useSidebarStore } from '@/hooks/stores/sidebarStore'
import { focusSidebarFromRoute } from '@/hooks/useFocusSidebarFromRoute.ui'
import { hotkeysCatalog } from '@/hotkeysCatalog'
import { DEFAULT_ZOOM_LEVEL, MAX_ZOOM_LEVEL, MIN_ZOOM_LEVEL, ZOOM_STEP } from '@/integrations/desktop/zoom'
import { isDesktop } from '@/lib/utils'

export const GlobalHotkeysProps = Schema.Struct({
	// What `useHorizontalTabs().isAvailable` returned.
	horizontalTabsAvailable: Schema.Boolean,
})

// `useHorizontalTabs().selectAdjacentTab(direction)`: the parent runs it against its tab context.
export const GlobalHotkeysEvents = UiSchema.TaggedEnum({
	RequestedSelectAdjacentTab: { direction: Schema.Literals([-1, 1]) },
})

const GlobalHotkeysMessage = UiSchema.TaggedEnum({
	ChangedHotkeyHelpOpen: { isOpen: Schema.Boolean },
	PressedHotkeyHelpHotkey: {},
	PressedTasksViewHotkey: {},
	PressedSettingsHotkey: {},
	PressedHistoryBackHotkey: {},
	PressedHistoryForwardHotkey: {},
	PressedPreviousHorizontalTabHotkey: {},
	PressedNextHorizontalTabHotkey: {},
	PressedToggleSidebarHotkey: {},
	PressedZoomInHotkey: {},
	PressedZoomOutHotkey: {},
	PressedResetZoomHotkey: {},
	PressedFocusLeftHotkey: {},
	PressedFocusRightHotkey: {},
})

const rightPaneAvailable = (): boolean => {
	const viewer = useArtifactViewerStore.getState()
	return (
		getRightPaneController() !== null ||
		viewer.isSidebarViewerMounted ||
		viewer.isFullscreen ||
		viewer.isFullscreenModalOpen
	)
}

const OpenHotkeyHelp = Command.make('app/global-hotkeys/OpenHotkeyHelp', {}, () =>
	Effect.sync(() => {
		useHotkeyHelpStore.getState().open()
		return Component.noop
	}),
)

const GoToTasks = Command.make('app/global-hotkeys/GoToTasks', {}, () =>
	// One Tasks tab now; the layout it renders is a persisted preference, not a route, so this always lands on the same place.
	navigate({ to: '/sessions', search: { tab: 'tasks' } }).pipe(Effect.as(Component.noop)),
)

// `navigateToSettings(navigate)`.
const GoToSettings = Command.make('app/global-hotkeys/GoToSettings', {}, () =>
	navigate({ to: SETTINGS_SECTION_PATHS[DEFAULT_SETTINGS_SECTION] }).pipe(Effect.as(Component.noop)),
)

const GoBackInHistory = Command.make('app/global-hotkeys/GoBackInHistory', {}, () =>
	Effect.sync(() => {
		readRouter().history.back()
		return Component.noop
	}),
)

const GoForwardInHistory = Command.make('app/global-hotkeys/GoForwardInHistory', {}, () =>
	Effect.sync(() => {
		readRouter().history.forward()
		return Component.noop
	}),
)

// Opening focuses the sidebar; closing returns focus to main content.
const ToggleSidebar = Command.make('app/global-hotkeys/ToggleSidebar', {}, () =>
	Effect.suspend(() => {
		const { sidebarCollapsed, setSidebarCollapsed } = useSidebarStore.getState()
		if (sidebarCollapsed) {
			setSidebarCollapsed(false)
			return focusSidebarFromRoute
		}
		setSidebarCollapsed(true)
		return Effect.sync(() => focusMainAndReleaseSpatialDomFocus())
	}).pipe(Effect.as(Component.noop)),
)

const ZoomIn = Command.make('app/global-hotkeys/ZoomIn', {}, () =>
	Effect.sync(() => {
		const { zoomLevel, setZoomLevel } = useSettingsStore.getState()
		setZoomLevel(Math.round(Math.min(zoomLevel + ZOOM_STEP, MAX_ZOOM_LEVEL) * 100) / 100)
		return Component.noop
	}),
)

const ZoomOut = Command.make('app/global-hotkeys/ZoomOut', {}, () =>
	Effect.sync(() => {
		const { zoomLevel, setZoomLevel } = useSettingsStore.getState()
		setZoomLevel(Math.round(Math.max(zoomLevel - ZOOM_STEP, MIN_ZOOM_LEVEL) * 100) / 100)
		return Component.noop
	}),
)

const ResetZoom = Command.make('app/global-hotkeys/ResetZoom', {}, () =>
	Effect.sync(() => {
		useSettingsStore.getState().setZoomLevel(DEFAULT_ZOOM_LEVEL)
		return Component.noop
	}),
)

// Spatial focus left: RIGHT_PANE -> MAIN -> LEFT_NAV.
const MoveFocusLeft = Command.make('app/global-hotkeys/MoveFocusLeft', {}, () =>
	Effect.suspend(() => {
		moveKeyboardFocusLeft(rightPaneAvailable())
		if (useFocusStore.getState().focusedArea !== 'LEFT_NAV') {
			return Effect.void
		}
		const { sidebarCollapsed, setSidebarCollapsed } = useSidebarStore.getState()
		if (sidebarCollapsed) {
			setSidebarCollapsed(false)
		}
		return focusSidebarFromRoute
	}).pipe(Effect.as(Component.noop)),
)

// Spatial focus right: LEFT_NAV -> MAIN -> RIGHT_PANE when mounted.
const MoveFocusRight = Command.make('app/global-hotkeys/MoveFocusRight', {}, () =>
	Effect.sync(() => {
		if (useFocusStore.getState().focusedArea === 'MAIN') {
			getRightPaneController()?.expand()
		}
		moveKeyboardFocusRight(rightPaneAvailable())
		if (useFocusStore.getState().focusedArea === 'RIGHT_PANE') {
			requestAnimationFrame(() => focusRightPaneSurface())
		}
		return Component.noop
	}),
)

const SIDEBAR_SCOPES = [
	HOTKEY_SCOPES.ROOT,
	HOTKEY_SCOPES.SESSIONS_LIST,
	HOTKEY_SCOPES.SESSION_DETAIL,
	HOTKEY_SCOPES.TASK_DETAIL,
	HOTKEY_SCOPES.DRAFT_LAUNCHER,
]

const SPATIAL_SCOPES = [
	...SIDEBAR_SCOPES,
	HOTKEY_SCOPES.ARTIFACT_PANEL,
	HOTKEY_SCOPES.ARTIFACT_FULLSCREEN,
	HOTKEY_SCOPES.ARTIFACT_V2_PANEL_REVIEW,
	HOTKEY_SCOPES.ARTIFACT_V2_FULLSCREEN_REVIEW,
]

const shortcuts = hotkeysCatalog.global.shortcuts
const desktopShortcuts = hotkeysCatalog.desktopApp.shortcuts

// Global hotkey handlers that apply across the entire application. These use the wildcard scope and are always active.
// Draws nothing. Draw it as `GlobalHotkeys(h, { props: { horizontalTabsAvailable }, onEmit: { RequestedSelectAdjacentTab: ({ direction }) => msg } })`.
export const GlobalHotkeys = Html.component({
	name: 'GlobalHotkeys',
	props: GlobalHotkeysProps,
	model: Schema.Struct({ isHotkeyHelpOpen: Schema.Boolean }),
	message: GlobalHotkeysMessage,
	events: GlobalHotkeysEvents,
}).make({
	init: () => ({ isHotkeyHelpOpen: useHotkeyHelpStore.getState().isOpen }),
	update: {
		ChangedHotkeyHelpOpen: ($, { isOpen }) => $.evolve({ isHotkeyHelpOpen: isOpen }),
		PressedHotkeyHelpHotkey: ($) => $.evolve({}).run(OpenHotkeyHelp.make()),
		PressedTasksViewHotkey: ($) => $.evolve({}).run(GoToTasks.make()),
		PressedSettingsHotkey: ($) => $.evolve({}).run(GoToSettings.make()),
		PressedHistoryBackHotkey: ($) => $.evolve({}).run(GoBackInHistory.make()),
		PressedHistoryForwardHotkey: ($) => $.evolve({}).run(GoForwardInHistory.make()),
		PressedPreviousHorizontalTabHotkey: ($) =>
			$.emit(GlobalHotkeysEvents.RequestedSelectAdjacentTab({ direction: -1 })),
		PressedNextHorizontalTabHotkey: ($) => $.emit(GlobalHotkeysEvents.RequestedSelectAdjacentTab({ direction: 1 })),
		PressedToggleSidebarHotkey: ($) => $.evolve({}).run(ToggleSidebar.make()),
		PressedZoomInHotkey: ($) => $.evolve({}).run(ZoomIn.make()),
		PressedZoomOutHotkey: ($) => $.evolve({}).run(ZoomOut.make()),
		PressedResetZoomHotkey: ($) => $.evolve({}).run(ResetZoom.make()),
		PressedFocusLeftHotkey: ($) => $.evolve({}).run(MoveFocusLeft.make()),
		PressedFocusRightHotkey: ($) => $.evolve({}).run(MoveFocusRight.make()),
	},
	subscriptions: ({ model, props }) => {
		const enabled = !model.isHotkeyHelpOpen
		const zoomEnabled = enabled && isDesktop()
		const tabsEnabled = enabled && props.horizontalTabsAvailable
		return [
			Subscription.make(
				'hotkey-help-open',
				zustandStream(useHotkeyHelpStore, (state) => state.isOpen).pipe(
					Stream.map((isOpen) => GlobalHotkeysMessage.ChangedHotkeyHelpOpen({ isOpen })),
				),
			),
			Subscription.make(
				'hotkey-help',
				appHotkeyStream(shortcuts.hotkeyHelp.reactHotkeys, {
					enableOnFormTags: false,
					enableOnContentEditable: false,
					preventDefault: true,
					useKey: true,
				}).pipe(Stream.map(() => GlobalHotkeysMessage.PressedHotkeyHelpHotkey())),
			),
			enabled &&
				Subscription.make(
					'tasks-view',
					appHotkeyStream(shortcuts.tasksView.reactHotkeys, {
						enableOnFormTags: false,
						enableOnContentEditable: false,
						preventDefault: true,
					}).pipe(Stream.map(() => GlobalHotkeysMessage.PressedTasksViewHotkey())),
				),
			// Open settings with the platform shortcut
			enabled &&
				Subscription.make(
					'settings',
					appHotkeyStream(shortcuts.settings.reactHotkeys, {
						enableOnFormTags: true,
						enableOnContentEditable: true,
						preventDefault: true,
					}).pipe(Stream.map(() => GlobalHotkeysMessage.PressedSettingsHotkey())),
				),
			// Browser history navigation: Cmd+[ goes back and Cmd+] goes forward
			Subscription.make(
				'history-back',
				appHotkeyStream('meta+[', {
					enableOnFormTags: true,
					enableOnContentEditable: true,
					preventDefault: true,
					useKey: true,
				}).pipe(Stream.map(() => GlobalHotkeysMessage.PressedHistoryBackHotkey())),
			),
			Subscription.make(
				'history-forward',
				appHotkeyStream('meta+]', {
					enableOnFormTags: true,
					enableOnContentEditable: true,
					preventDefault: true,
					useKey: true,
				}).pipe(Stream.map(() => GlobalHotkeysMessage.PressedHistoryForwardHotkey())),
			),
			tabsEnabled &&
				Subscription.make(
					'previous-horizontal-tab',
					appHotkeyStream(shortcuts.previousHorizontalTab.reactHotkeys, {
						enableOnFormTags: true,
						enableOnContentEditable: true,
						preventDefault: true,
						useKey: true,
					}).pipe(Stream.map(() => GlobalHotkeysMessage.PressedPreviousHorizontalTabHotkey())),
				),
			tabsEnabled &&
				Subscription.make(
					'next-horizontal-tab',
					appHotkeyStream(shortcuts.nextHorizontalTab.reactHotkeys, {
						enableOnFormTags: true,
						enableOnContentEditable: true,
						preventDefault: true,
						useKey: true,
					}).pipe(Stream.map(() => GlobalHotkeysMessage.PressedNextHorizontalTabHotkey())),
				),
			// Toggle left sidebar: Cmd+B on macOS, Ctrl+B elsewhere
			Subscription.make(
				'toggle-sidebar',
				appHotkeyStream(shortcuts.toggleSidebar.reactHotkeys, {
					scopes: SIDEBAR_SCOPES,
					enableOnFormTags: true,
					enableOnContentEditable: true,
					preventDefault: true,
				}).pipe(Stream.map(() => GlobalHotkeysMessage.PressedToggleSidebarHotkey())),
			),
			// Prevent escape key from exiting fullscreen mode (on macOS ESC exits fullscreen by default): nothing to report.
			Subscription.make(
				'escape',
				appHotkeyStream('escape', { enableOnFormTags: true, preventDefault: true }).pipe(Stream.drain),
			),
			zoomEnabled &&
				Subscription.make(
					'zoom-in',
					appHotkeyStream(desktopShortcuts.zoomIn.reactHotkeys, {
						enableOnFormTags: true,
						enableOnContentEditable: true,
						preventDefault: true,
					}).pipe(Stream.map(() => GlobalHotkeysMessage.PressedZoomInHotkey())),
				),
			zoomEnabled &&
				Subscription.make(
					'zoom-out',
					appHotkeyStream(desktopShortcuts.zoomOut.reactHotkeys, {
						enableOnFormTags: true,
						enableOnContentEditable: true,
						preventDefault: true,
					}).pipe(Stream.map(() => GlobalHotkeysMessage.PressedZoomOutHotkey())),
				),
			zoomEnabled &&
				Subscription.make(
					'reset-zoom',
					appHotkeyStream(desktopShortcuts.resetZoom.reactHotkeys, {
						enableOnFormTags: true,
						enableOnContentEditable: true,
						preventDefault: true,
					}).pipe(Stream.map(() => GlobalHotkeysMessage.PressedResetZoomHotkey())),
				),
			Subscription.make(
				'focus-left',
				appHotkeyStream('shift+h', {
					scopes: SPATIAL_SCOPES,
					enableOnFormTags: false,
					preventDefault: true,
				}).pipe(Stream.map(() => GlobalHotkeysMessage.PressedFocusLeftHotkey())),
			),
			Subscription.make(
				'focus-right',
				appHotkeyStream('shift+l', {
					scopes: SPATIAL_SCOPES,
					enableOnFormTags: false,
					preventDefault: true,
				}).pipe(Stream.map(() => GlobalHotkeysMessage.PressedFocusRightHotkey())),
			),
		]
	},
	view: (h) => h.text(''),
})
