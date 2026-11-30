import type { Theme } from '@humanlayer/ui/components/theme-provider'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Stream } from 'effect'

import { navigate, readRouter, routerStateStream } from '@/effect-ui/router.ui'
import { setWindowTheme } from '@/integrations/desktop/theme'

import { useSettingsStore } from './stores/settingsStore'
import { useTaskViewPreferencesStore } from './stores/taskViewPreferencesStore'
import { boardCounterpart, supportsMinimalistLayout, TAB_OVERRIDE_KEY, tabOverride } from './use-minimalist-layout'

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
