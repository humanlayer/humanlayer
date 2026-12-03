import type { Html } from '@effect/ui/html'

/**
 * Dev-only overlay that mimics the macOS traffic lights at the position they
 * occupy in the Tauri overlay-titlebar window. See FakeMacTrafficLights.tsx for the geometry.
 */
export const FakeMacTrafficLights = <Msg>(h: Html.H<Msg>) =>
	h.div
		.attr('aria-hidden', 'true')
		.class('pointer-events-none fixed left-4 top-3 z-[9999] flex items-center gap-2')
		.children(
			h.span.class('h-3 w-3 rounded-full bg-[#ff5f57]'),
			h.span.class('h-3 w-3 rounded-full bg-[#febc2e]'),
			h.span.class('h-3 w-3 rounded-full bg-[#28c840]'),
		)
