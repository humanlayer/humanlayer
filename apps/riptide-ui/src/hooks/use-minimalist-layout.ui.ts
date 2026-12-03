import type { Theme } from '@humanlayer/ui/components/theme-provider.ui'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Stream } from 'effect'

import { navigate, readRouter, routerStateStream } from '@/effect-ui/router.ui'
import { setWindowTheme } from '@/integrations/desktop/theme'

import { useSettingsStore } from './stores/settingsStore'
import { type TaskViewLayout, useTaskViewPreferencesStore } from './stores/taskViewPreferencesStore'

export function supportsMinimalistLayout(pathname: string, search: Record<string, unknown> = {}): boolean {
	if (pathname === '/tasks/new' || pathname === '/sessions/draft' || search.tab) return false
	// Document and diff links open the side panel here, and ?focus=workspace lands on the thread, which shows
	// workspace setup in place. Comment links without a document keep the standard viewers.
	if ((search.comment || search.commentId) && !search.artifactId) return false
	return (
		pathname === '/' ||
		pathname === '/pull-requests' ||
		pathname === '/board' ||
		pathname === '/artifacts' ||
		// The minimalist archive lives in settings; these routes send it there.
		pathname === '/archive/tasks' ||
		pathname === '/archive/sessions' ||
		/^\/(tasks|sessions)\/[^/]+\/?$/.test(pathname) ||
		pathname === '/settings' ||
		pathname.startsWith('/settings/')
	)
}

/** `?minimal_ui=true|false` (or the short `?minui=`) overrides the setting, which keeps tests and shared links deterministic. */
export function minimalistLayoutOverride(search: Record<string, unknown>): boolean | undefined {
	const value = search.minimal_ui ?? search.minui
	if (value === true || value === 'true') return true
	if (value === false || value === 'false') return false
	return undefined
}

export const TAB_OVERRIDE_KEY = 'hl-minimal-ui'

/** The override lasts for the browser tab, so in-app navigation that drops the query keeps the same interface. */
export function tabOverride(search: Record<string, unknown>): boolean | undefined {
	const fromUrl = minimalistLayoutOverride(search)
	try {
		if (fromUrl !== undefined) {
			if (sessionStorage.getItem(TAB_OVERRIDE_KEY) !== String(fromUrl))
				sessionStorage.setItem(TAB_OVERRIDE_KEY, String(fromUrl))
			return fromUrl
		}
		const stored = sessionStorage.getItem(TAB_OVERRIDE_KEY)
		return stored === null ? undefined : stored === 'true'
	} catch {
		return fromUrl
	}
}

/**
 * The board has a route in the minimalist interface but is a layout of the tasks page in the standard
 * one, so switching from either board lands on the other. Returns where to go, or null to stay put.
 */
export function boardCounterpart(
	pathname: string,
	search: Record<string, unknown>,
	toMinimalist: boolean,
	layout: TaskViewLayout,
): '/board' | '/' | null {
	const tasksTab = search.tab === undefined || search.tab === 'tasks' || search.tab === 'kanban'
	if (toMinimalist && pathname === '/' && tasksTab && (layout === 'board' || search.tab === 'kanban')) return '/board'
	if (!toMinimalist && pathname === '/board') return '/'
	return null
}

// `useMinimalistLayout()` as a Stream: the setting, the tab override and the route's support for it, now and after
// each change. The tab override is stored while the value is computed, as it was while the hook rendered.
//   Subscription.make('minimalist', minimalistLayoutStream().pipe(Stream.map(toMessage)))
export const minimalistLayoutStream = (): Stream.Stream<boolean> =>
	Stream.zipLatest(
		zustandStream(useSettingsStore, (state) => state.minimalistUiEnabled),
		routerStateStream((state) => state.location),
	).pipe(
		Stream.map(([enabled, location]) => minimalistLayoutOf(enabled, location)),
		Stream.changes,
	)

// The value of `useMinimalistLayout()` for the setting and the location: what `init` reads before the stream's first value.
export const minimalistLayoutOf = (
	enabled: boolean,
	location: { readonly pathname: string; readonly search: unknown },
): boolean => {
	// SAFETY: the router parses search params into an object, as the hook assumed.
	const search = location.search as Readonly<Record<string, unknown>>
	return (tabOverride(search) ?? enabled) && supportsMinimalistLayout(location.pathname, search)
}

// `useWindowThemeReporter()` given the value of `minimalistLayoutStream()`: the standard theme reports to the
// window only outside the minimalist frame.
export const windowThemeReporter = (minimalist: boolean): ((theme: Theme) => Promise<void>) | undefined =>
	minimalist ? undefined : setWindowTheme

// The function `useToggleMinimalistLayout()` returned, for a Command body, reading the location as it is when it runs.
export const toggleMinimalistLayout: Effect.Effect<void> = Effect.suspend(() => {
	const { location } = readRouter().state
	// SAFETY: the router parses search params into an object, as the hook assumed.
	const search = location.search as Readonly<Record<string, unknown>>
	const settings = useSettingsStore.getState()
	const next = !(tabOverride(search) ?? settings.minimalistUiEnabled)
	try {
		sessionStorage.removeItem(TAB_OVERRIDE_KEY)
	} catch {
		// Without storage there is no tab override to clear.
	}
	settings.setMinimalistUiEnabled(next)
	const preferences = useTaskViewPreferencesStore.getState()
	const board = boardCounterpart(location.pathname, search, next, preferences.layout)
	if (board === '/') {
		preferences.setLayout('board')
	}
	if (board) {
		return navigate({ to: board, search: {} })
	}
	if ('minimal_ui' in search || 'minui' in search) {
		return navigate({
			to: '.',
			search: (previous) => {
				// SAFETY: the previous search is the parsed search object.
				const { minimal_ui: _minimalUi, minui: _minui, ...rest } = previous as Record<string, unknown>
				return rest
			},
			replace: true,
		})
	}
	return Effect.void
})
