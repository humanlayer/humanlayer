import type { HotkeysScopeContextType } from '@humanlayer/react-hotkeys-hook'
import { announceBridge, stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Fiber, Stream } from 'effect'
import { afterEach, describe, expect, it } from 'vitest'

import { scopeManager } from '@/hooks/hotkeys/scopeManager'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

import { HotkeyScopesBridge } from './bridge-keys'
import { type HotkeyOptions, type HotkeyPress, hotkeyScopeStream, hotkeyStream, scopesActive } from './hotkeys.ui'

// Streams start on Effect's scheduler: give them a few macrotasks.
const tick = () => new Promise((resolve) => setTimeout(resolve, 10))

const publishScopes = (activeScopes: string[], calls: string[] = []) => {
	const context: HotkeysScopeContextType = {
		activeScopes,
		enableScope: (scope) => calls.push(`enable ${scope}`),
		disableScope: (scope) => calls.push(`disable ${scope}`),
		toggleScope: (scope) => calls.push(`toggle ${scope}`),
	}
	stageBridge(HotkeyScopesBridge, context)
	announceBridge()
	return calls
}

const running: Fiber.Fiber<void>[] = []

const collect = async (keys: string, options?: HotkeyOptions) => {
	const presses: HotkeyPress[] = []
	running.push(
		Effect.runFork(
			hotkeyStream(keys, options).pipe(Stream.runForEach((press) => Effect.sync(() => presses.push(press)))),
		),
	)
	await tick()
	return presses
}

// Dispatched synchronously; the press reaches the collected array a moment later.
const press = async (init: KeyboardEventInit, target: EventTarget = document, type = 'keydown') => {
	const event = new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init })
	target.dispatchEvent(event)
	await tick()
	return event
}

const keyUp = (init: KeyboardEventInit, target: EventTarget = document) => press(init, target, 'keyup')

const appended = <E extends HTMLElement>(element: E) => {
	document.body.append(element)
	return element
}

afterEach(async () => {
	await Promise.all(running.splice(0).map((fiber) => Effect.runPromise(Fiber.interrupt(fiber))))
	document.body.replaceChildren()
})

describe('scopes', () => {
	it('follows the hook: no scopes always, wildcard always, otherwise one must be active', () => {
		expect(scopesActive([], undefined)).toBe(true)
		expect(scopesActive([], ['a'])).toBe(false)
		expect(scopesActive(['*', '.'], ['a'])).toBe(true)
		expect(scopesActive(['b', '.'], ['a'])).toBe(false)
		expect(scopesActive(['a', '.'], 'a')).toBe(true)
	})

	it('listens only while a scope is active, and starts when the bridge activates it', async () => {
		publishScopes(['tasks.list', '.'])
		const presses = await collect('j', { scopes: [HOTKEY_SCOPES.ARTIFACT_DETAIL] })
		await press({ key: 'j', code: 'KeyJ' })
		expect(presses).toHaveLength(0)
		publishScopes([HOTKEY_SCOPES.ARTIFACT_DETAIL, '.'])
		// The stream re-subscribes after the scope change; a slow runner needs more than a tick, so press until it hears.
		for (let tries = 0; tries < 100 && presses.length === 0; tries++) {
			await tick()
			await press({ key: 'j', code: 'KeyJ' })
		}
		expect(presses.map((p) => p.hotkey)).toEqual(['j'])
		publishScopes(['tasks.list'])
		await tick()
		await press({ key: 'j', code: 'KeyJ' })
		expect(presses).toHaveLength(1)
	})
})

describe('hotkeyStream', () => {
	it('matches the typed key, names like Escape and enter, and exact modifiers', async () => {
		publishScopes(['*', '.'])
		const escape = await collect('Escape', { scopes: ['tasks.list'] })
		const enter = await collect('enter')
		const shiftG = await collect('shift+g')
		await press({ key: 'Escape', code: 'Escape' })
		await press({ key: 'Enter', code: 'Enter' })
		await press({ key: 'g', code: 'KeyG' })
		await press({ key: 'G', code: 'KeyG', shiftKey: true })
		await press({ key: 'Enter', code: 'Enter', metaKey: true })
		expect(escape).toHaveLength(1)
		expect(enter).toHaveLength(1)
		expect(shiftG.map((p) => [p.hotkey, p.shift])).toEqual([['shift+g', true]])
	})

	it('ignores keys typed in form fields and contenteditable unless the options allow them', async () => {
		publishScopes(['*'])
		const plain = await collect('j')
		const onInputs = await collect('j', { enableOnFormTags: ['input'] })
		const everywhere = await collect('j', { enableOnFormTags: true, enableOnContentEditable: true })
		const input = appended(document.createElement('input'))
		const textarea = appended(document.createElement('textarea'))
		const textbox = appended(document.createElement('div'))
		textbox.setAttribute('role', 'textbox')
		const editable = appended(document.createElement('div'))
		editable.contentEditable = 'true'
		for (const target of [input, textarea, textbox, editable]) {
			await press({ key: 'j', code: 'KeyJ' }, target)
		}
		expect(plain).toHaveLength(0)
		expect(onInputs).toHaveLength(1)
		expect(everywhere).toHaveLength(4)
		await press({ key: 'j', code: 'KeyJ' }, appended(document.createElement('button')))
		expect(plain).toHaveLength(1)
	})

	it('prevents the default only when asked', async () => {
		publishScopes(['*'])
		await collect('f', { preventDefault: true })
		await collect('k')
		expect((await press({ key: 'f', code: 'KeyF' })).defaultPrevented).toBe(true)
		expect((await press({ key: 'k', code: 'KeyK' })).defaultPrevented).toBe(false)
	})

	it('fires a sequence once both keys came in order', async () => {
		publishScopes(['*'])
		const presses = await collect('g>g', { preventDefault: true })
		await press({ key: 'g', code: 'KeyG' })
		expect(presses).toHaveLength(0)
		const second = await press({ key: 'g', code: 'KeyG' })
		expect(presses.map((p) => p.hotkey)).toEqual(['g>g'])
		expect(second.defaultPrevented).toBe(false)
		await press({ key: 'g', code: 'KeyG' })
		await press({ key: 'x', code: 'KeyX' })
		await press({ key: 'g', code: 'KeyG' })
		expect(presses).toHaveLength(1)
	})

	it('fires on keydown by default and on keyup when asked', async () => {
		publishScopes(['*'])
		const down = await collect('e')
		const up = await collect('e', { keyup: true })
		await press({ key: 'e', code: 'KeyE' })
		expect([down.length, up.length]).toEqual([1, 0])
		await keyUp({ key: 'e', code: 'KeyE' })
		expect([down.length, up.length]).toEqual([1, 1])
	})

	it('rejects a chord of two non-modifier keys it cannot match', () => {
		expect(() => hotkeyStream('a+b')).toThrow(/several non-modifier keys/)
	})
})

describe('hotkeyScopeStream', () => {
	it('activates its scope while held and restores the top of the stack after', async () => {
		const calls = publishScopes(['tasks.list', '.'])
		const fiber = Effect.runFork(
			Stream.runDrain(hotkeyScopeStream({ scope: HOTKEY_SCOPES.ARTIFACT_DETAIL, componentName: 'Test' })),
		)
		await tick()
		expect(calls).toEqual(['disable tasks.list', 'enable artifacts.detail', 'enable .'])
		expect(scopeManager.getActiveScope()).toBe(HOTKEY_SCOPES.ARTIFACT_DETAIL)
		calls.length = 0
		await Effect.runPromise(Fiber.interrupt(fiber))
		await tick()
		expect(calls).toEqual(['disable artifacts.detail', 'enable .'])
		expect(scopeManager.getStack()).toHaveLength(0)
	})
})
