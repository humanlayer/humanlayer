import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Queue } from 'effect'
import { expect, it } from 'vitest'

import {
	disabled,
	enabled,
	INITIALLY_ACTIVE_SCOPES,
	toggled,
} from '@/components/shared-artifact/SharedArtifactProviders.ui'

import { HotkeyScopesBridge } from './bridge-keys'
import { HotkeyScopesProviderMessage, settleScopes } from './hotkey-scopes.ui'

const start = () => ({
	activeScopes: INITIALLY_ACTIVE_SCOPES,
	requests: Effect.runSync(Queue.unbounded<typeof HotkeyScopesProviderMessage.Type>()),
})

it('starts with the wildcard and the dot scope, and the first enabled scope replaces the wildcard', () => {
	expect(INITIALLY_ACTIVE_SCOPES).toEqual(['*', '.'])
	const model = start()
	const next = settleScopes(model, enabled(model.activeScopes, 'session'))
	expect(next.activeScopes).toEqual(['session'])
	expect(readBridge(HotkeyScopesBridge).activeScopes).toEqual(['session'])
})

it('keeps the model and publishes nothing when a rule changes nothing', () => {
	const model = settleScopes(start(), ['a', 'b'])
	const published = readBridge(HotkeyScopesBridge)
	expect(settleScopes(model, enabled(model.activeScopes, 'a'))).toBe(model)
	expect(settleScopes(model, disabled(model.activeScopes, 'missing'))).toBe(model)
	expect(readBridge(HotkeyScopesBridge)).toBe(published)
})

it('adds a scope once, removes it, and toggles it', () => {
	expect(enabled(['a'], 'b')).toEqual(['a', 'b'])
	expect(disabled(['a', 'b'], 'a')).toEqual(['b'])
	expect(toggled(['a'], 'b')).toEqual(['a', 'b'])
	expect(toggled(['a', 'b'], 'b')).toEqual(['a'])
	expect(toggled(['*', '.'], 'b')).toEqual(['b'])
})

it('hands the bridged callbacks to the provider as requests, in order', () => {
	const model = settleScopes(start(), ['a'])
	const { enableScope, disableScope, toggleScope } = readBridge(HotkeyScopesBridge)
	enableScope('b')
	disableScope('a')
	toggleScope('c')
	expect(Effect.runSync(Queue.takeAll(model.requests))).toEqual([
		HotkeyScopesProviderMessage.RequestedEnableScope({ scope: 'b' }),
		HotkeyScopesProviderMessage.RequestedDisableScope({ scope: 'a' }),
		HotkeyScopesProviderMessage.RequestedToggleScope({ scope: 'c' }),
	])
})
