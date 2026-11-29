import { HtmlLocator, HtmlPlay } from '@effect/ui/html/testing'
import { Locator, TestHost } from '@effect/ui/testing'
import { it } from '@effect/vitest'
import type { HotkeysScopeContextType } from '@humanlayer/react-hotkeys-hook'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect } from 'effect'
import { afterEach, beforeEach } from 'vitest'

import { HotkeyScopesBridge } from '@/effect-ui/bridge-keys'
import { scopeManager } from '@/hooks/hotkeys/scopeManager'

import { HotkeyScopeDebugger } from './HotkeyScopeDebugger.ui'

const title = HtmlLocator.role('heading', { name: 'Hotkey Scope Stack' })

const pressToggle = () =>
	document.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', code: 'KeyH', altKey: true, shiftKey: true }))

beforeEach(() => {
	// SAFETY: the port reads only `activeScopes`, which the stand-in has.
	const context = { activeScopes: ['*', 'root'] } as unknown as HotkeysScopeContextType
	stageBridge(HotkeyScopesBridge, context)
})

afterEach(() => {
	scopeManager.getStack().forEach((entry) => scopeManager.remove(entry.id))
})

it.layer(TestHost.layer())('hotkey scope debugger (port)', (it) => {
	it.effect('is hidden until Alt+Shift+H, then lists the scopes and the stack', () =>
		Effect.gen(function* () {
			scopeManager.push({ id: 'a', scope: 'sessions', rootDisabled: false, timestamp: 1, component: 'Sessions' })
			scopeManager.push({ id: 'b', scope: 'dialog', rootDisabled: true, timestamp: 2 })
			const play = yield* HtmlPlay.make(HotkeyScopeDebugger, {})
			yield* TestHost.settle
			yield* play.expect(title).toBeAbsent()
			pressToggle()
			yield* TestHost.settle
			yield* play.expect(title).toExist()
			yield* play.expect(Locator.text('*, root')).toExist()
			yield* play.expect(Locator.text('Stack (2):')).toExist()
			yield* play.expect(Locator.text('sessions (Sessions)')).toExist()
			yield* play.expect(Locator.text('> dialog [root disabled]')).toExist()
			yield* play.click(HtmlLocator.role('button', { name: 'x' }))
			yield* play.expect(title).toBeAbsent()
		}),
	)
})
