import { Command, Component } from '@effect/ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, type Stream } from 'effect'

import { setWindowAppearance } from '@/integrations/desktop/theme'

import type { ThemePreference } from './ui-state.ui'

export function subscribeScheme(onChange: () => void) {
	const media = matchMedia('(prefers-color-scheme: dark)')
	media.addEventListener('change', onChange)
	return () => media.removeEventListener('change', onChange)
}

// `useMinimalistDark()` in two parts. The preference is `h.reads.ui.theme` from the `UiProvider` in `./ui-state.ui`;
// the system side is this Stream (the Model field starts at `false`, as the hook's server snapshot did):
//   Subscription.make('system-dark', systemDarkStream().pipe(Stream.map((systemDark) => ChangedSystemDark({ systemDark }))))
// and `isMinimalistDark(theme, systemDark)` is the hook's result.
export const systemDarkStream = (): Stream.Stream<boolean> =>
	storeStream({ subscribe: subscribeScheme, read: () => matchMedia('(prefers-color-scheme: dark)').matches })

export const isMinimalistDark = (theme: ThemePreference, systemDark: boolean): boolean =>
	theme === 'dark' || (theme === 'system' && systemDark)

// `useWindowAppearance()`: hands the preference to the desktop window. Run it from the frame's `init` with the theme
// there; `UiProvider`'s `PickedTheme` sends later changes. The window decides what prefers-color-scheme reports, so the
// preference goes as is: a resolved light or dark for System would pin the media query.
//   init: ($) => $.set(model).run(HandWindowAppearance.make({ theme }))
export const HandWindowAppearance = Command.make(
	'app/minimalist/HandWindowAppearance',
	{ args: { theme: opaque<ThemePreference>() } },
	({ theme }) => Effect.ignore(Effect.tryPromise(() => setWindowAppearance(theme))).pipe(Effect.as(Component.noop)),
)
