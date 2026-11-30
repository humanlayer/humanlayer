import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Locator } from '@effect/ui/testing'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, type Scope } from 'effect'
import { beforeAll, expect, it } from 'vitest'

import { RouterBridge } from '@/effect-ui/bridge-keys'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'

import { Sidebar } from './Sidebar.ui'

const run = (body: Effect.Effect<void, unknown, Scope.Scope>) => Effect.runPromise(body.pipe(Effect.scoped))

// `hrefOf` only asks the router to build a location and its history to write it.
beforeAll(() => {
	// The scene gives `UiProvider` its default value first, and its `init` reads the window width.
	Object.defineProperty(globalThis, 'matchMedia', { value: () => ({ matches: false }), configurable: true })
	const router = {
		buildLocation: (options: { to: string }) => ({ href: options.to }),
		history: { createHref: (href: string) => href },
	}
	// SAFETY: the test router implements the two members `hrefOf` reads.
	stageBridge(RouterBridge, router as never)
})

const ui = (attentionView: boolean) => ({
	sidebarOpen: true,
	taskSidebarOpen: true,
	attentionView,
	panelOpen: false,
	searchOpen: false,
	theme: 'system' as const,
	toast: null,
})

it('draws the brand, the switches and the main navigation as links', () =>
	run(
		Effect.gen(function* () {
			const s = (yield* HtmlScene.make(Sidebar, {})).shared(UiProvider, ui(false))
			s.expect(Locator.text('HumanLayer')).toExist()
			s.expect(HtmlLocator.role('button', { name: 'Search' })).toExist()
			s.expect(HtmlLocator.role('button', { name: 'What needs you' })).toExist()
			s.expect(HtmlLocator.role('button', { name: 'Close sidebar' })).toExist()
			s.expect(HtmlLocator.role('link', { name: /New task/ })).toExist()
			s.expect(HtmlLocator.role('link', { name: 'Board' })).toExist()
			s.expect(HtmlLocator.role('link', { name: 'Pull requests' })).toExist()
			s.expect(HtmlLocator.role('link', { name: 'Artifacts' })).toExist()
		}),
	))

it('opens the search, switches the attention view and closes the sidebar through the UI state', () =>
	run(
		Effect.gen(function* () {
			const s = (yield* HtmlScene.make(Sidebar, {})).shared(UiProvider, ui(false))
			s.click(HtmlLocator.role('button', { name: 'Search' }))
			s.sent(UiProvider, UiStateMessage.ChangedSearchOpen({ open: true }))
			s.click(HtmlLocator.role('button', { name: 'What needs you' }))
			s.sent(UiProvider, UiStateMessage.ToggledAttentionView())
			s.click(HtmlLocator.role('button', { name: 'Close sidebar' }))
			s.sent(UiProvider, UiStateMessage.ToggledSidebar())
		}),
	))

it('presses the attention switch while the attention view shows', () =>
	run(
		Effect.gen(function* () {
			const s = (yield* HtmlScene.make(Sidebar, {})).shared(UiProvider, ui(true))
			s.expect(HtmlLocator.role('button', { name: 'What needs you', pressed: true })).toExist()
		}),
	))
