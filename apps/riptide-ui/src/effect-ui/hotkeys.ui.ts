import { isHotkeyPressed, type Keys } from '@humanlayer/react-hotkeys-hook'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { heldStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Queue, Stream } from 'effect'

import { editableHasDomFocus, eventHasEditableTarget } from '@/hooks/hotkeys/editable-focus.ui'
import { hotkeyDebugLabel, recordHotkeyDebugEvent } from '@/hooks/hotkeys/focus-debug'
import { resolvePlatformHotkeys } from '@/hooks/hotkeys/platform-hotkeys'
import { scopeManager } from '@/hooks/hotkeys/scopeManager'
import { HOTKEY_SCOPES, type HotkeyScope } from '@/hooks/hotkeys/scopes'
import { type FocusedArea, useFocusStore } from '@/hooks/stores/focusStore'

import { HotkeyScopesBridge } from './bridge-keys'

// `useHotkeys` / `useAppHotkeys` / `HotkeyScopeBoundary` without React: the same matching rules as
// @humanlayer/react-hotkeys-hook 5.4.0 (its `useHotkeys` effect), as Streams for Subscriptions.

// What a hotkey Subscription delivers: plain data about the key event (a message can't hold the event itself).
export interface HotkeyPress {
	readonly hotkey: string
	readonly key: string
	readonly code: string
	readonly shift: boolean
	readonly alt: boolean
	readonly ctrl: boolean
	readonly meta: boolean
	readonly repeat: boolean
}

type FormTag =
	| 'input'
	| 'textarea'
	| 'select'
	| 'searchbox'
	| 'slider'
	| 'spinbutton'
	| 'menuitem'
	| 'menuitemcheckbox'
	| 'menuitemradio'
	| 'option'
	| 'radio'
	| 'textbox'

export interface HotkeyOptions {
	readonly scopes?: string | readonly string[] | undefined
	readonly enableOnFormTags?: readonly (FormTag | Uppercase<FormTag>)[] | boolean | undefined
	readonly enableOnContentEditable?: boolean | undefined
	// Decided from the event alone: the stream can't ask the Model. Gate on the Model by not declaring the Subscription.
	readonly ignoreEventWhen?: ((event: KeyboardEvent) => boolean) | undefined
	readonly preventDefault?: boolean | ((event: KeyboardEvent) => boolean) | undefined
	// The hook's callbacks often called `event.stopPropagation()`: say so here, the message can't.
	readonly stopPropagation?: boolean | undefined
	readonly keyup?: boolean | undefined
	readonly keydown?: boolean | undefined
	readonly useKey?: boolean | undefined
	readonly ignoreModifiers?: boolean | undefined
	readonly splitKey?: string | undefined
	readonly delimiter?: string | undefined
	readonly sequenceSplitKey?: string | undefined
	readonly sequenceTimeoutMs?: number | undefined
	readonly eventListenerOptions?: AddEventListenerOptions | boolean | undefined
}

const MODIFIERS = ['shift', 'alt', 'meta', 'mod', 'ctrl', 'control']

const ALIASES = new Map([
	['esc', 'escape'],
	['return', 'enter'],
	['left', 'arrowleft'],
	['right', 'arrowright'],
	['up', 'arrowup'],
	['down', 'arrowdown'],
	['ShiftLeft', 'shift'],
	['ShiftRight', 'shift'],
	['AltLeft', 'alt'],
	['AltRight', 'alt'],
	['MetaLeft', 'meta'],
	['MetaRight', 'meta'],
	['OSLeft', 'meta'],
	['OSRight', 'meta'],
	['ControlLeft', 'ctrl'],
	['ControlRight', 'ctrl'],
])

const OPTION_KEY_LETTERS = new Map([
	['å', 'a'],
	['∫', 'b'],
	['ç', 'c'],
	['∂', 'd'],
	['´', 'e'],
	['ƒ', 'f'],
	['©', 'g'],
	['˙', 'h'],
	['ˆ', 'i'],
	['∆', 'j'],
	['˚', 'k'],
	['¬', 'l'],
	['µ', 'm'],
	['˜', 'n'],
	['ø', 'o'],
	['π', 'p'],
	['œ', 'q'],
	['®', 'r'],
	['ß', 's'],
	['†', 't'],
	['¨', 'u'],
	['√', 'v'],
	['∑', 'w'],
	['≈', 'x'],
	['¥', 'y'],
	['Ω', 'z'],
])

const FORM_TAGS: readonly string[] = [
	'input',
	'textarea',
	'select',
	'searchbox',
	'slider',
	'spinbutton',
	'menuitem',
	'menuitemcheckbox',
	'menuitemradio',
	'option',
	'radio',
	'textbox',
]

const mapCode = (key: string) => (ALIASES.get(key.trim()) ?? key.trim()).toLowerCase().replace(/key|digit|numpad/, '')

interface ParsedHotkey {
	readonly alt: boolean
	readonly ctrl: boolean
	readonly shift: boolean
	readonly meta: boolean
	readonly mod: boolean
	readonly useKey: boolean
	readonly keys: readonly string[]
	readonly isSequence: boolean
	readonly hotkey: string
}

const parseHotkey = (input: string, splitKey: string, sequenceSplitKey: string, useKey: boolean): ParsedHotkey => {
	const hotkey = input.trim()
	const isSequence = hotkey.includes(sequenceSplitKey)
	const parts = hotkey
		.toLocaleLowerCase()
		.split(isSequence ? sequenceSplitKey : splitKey)
		.map(mapCode)
	return {
		alt: parts.includes('alt'),
		ctrl: parts.includes('ctrl') || parts.includes('control'),
		shift: parts.includes('shift'),
		meta: parts.includes('meta'),
		mod: parts.includes('mod'),
		useKey,
		keys: parts.filter((part) => !MODIFIERS.includes(part)),
		isSequence,
		hotkey,
	}
}

const isCustomElement = (target: Element) =>
	target.tagName !== '' && !target.tagName.startsWith('-') && target.tagName.includes('-')

const targetMatches = (event: KeyboardEvent, tags: readonly string[] | boolean): boolean => {
	const target = event.target instanceof Element ? event.target : null
	const first = event.composedPath()[0]
	const node =
		target !== null && isCustomElement(target) && event.composed && first instanceof Element ? first : target
	const tagName = node?.tagName
	const role = node?.getAttribute('role')
	if (tagName === undefined) {
		return false
	}
	if (typeof tags === 'boolean') {
		return tags
	}
	return tags.some((tag) => tag.toLowerCase() === tagName.toLowerCase() || tag === role)
}

const scopesActive = (active: readonly string[], scopes: string | readonly string[] | undefined): boolean => {
	if (active.length === 0 && scopes !== undefined) {
		return false
	}
	if (scopes === undefined) {
		return true
	}
	const wanted = typeof scopes === 'string' ? [scopes] : scopes
	return active.some((scope) => wanted.includes(scope)) || active.includes('*')
}

const PUNCTUATION = new Map([
	[' ', 'space'],
	[',', 'comma'],
])

const typedKeyOf = (event: KeyboardEvent): string => {
	if (event.altKey) {
		return OPTION_KEY_LETTERS.get(event.key) ?? event.key.toLowerCase()
	}
	return PUNCTUATION.get(event.key) ?? event.key.toLowerCase()
}

const matches = (event: KeyboardEvent, hotkey: ParsedHotkey, ignoreModifiers: boolean): boolean => {
	const { alt, meta, mod, shift, ctrl, keys, useKey } = hotkey
	const code = mapCode(event.code)
	if (
		!useKey &&
		!keys.includes(code) &&
		!['ctrl', 'control', 'unknown', 'meta', 'alt', 'shift', 'os'].includes(code)
	) {
		return false
	}
	if (!ignoreModifiers) {
		if ((alt !== event.altKey && code !== 'alt') || (shift !== event.shiftKey && code !== 'shift')) {
			return false
		}
		if (mod) {
			if (!event.metaKey && !event.ctrlKey) {
				return false
			}
		} else if (
			(meta !== event.metaKey && code !== 'meta' && code !== 'os') ||
			(ctrl !== event.ctrlKey && code !== 'ctrl' && code !== 'control')
		) {
			return false
		}
	}
	const lowered = keys.map((key) => key.toLowerCase())
	if (useKey) {
		const typed = typedKeyOf(event)
		if (keys.length === 1) {
			return (event.altKey && keys.includes(code)) || keys.includes(typed)
		}
		return keys.length === 0 || isHotkeyPressed(lowered)
	}
	if (keys.length === 1 && keys.includes(code)) {
		return true
	}
	if (keys.length > 0) {
		return keys.includes(code) && isHotkeyPressed(keys)
	}
	return true
}

const pressOf = (event: KeyboardEvent, hotkey: ParsedHotkey): HotkeyPress => ({
	hotkey: hotkey.hotkey,
	key: event.key,
	code: event.code,
	shift: event.shiftKey,
	alt: event.altKey,
	ctrl: event.ctrlKey,
	meta: event.metaKey,
	repeat: event.repeat,
})

const DEFAULT_SEQUENCE_TIMEOUT_MS = 1000

const listen = (keys: Keys, options: HotkeyOptions, emit: (press: HotkeyPress) => void): (() => void) => {
	const delimiter = options.delimiter ?? ','
	const splitKey = options.splitKey ?? '+'
	const sequenceSplitKey = options.sequenceSplitKey ?? '>'
	const joined = typeof keys === 'string' ? keys : keys.join(delimiter)
	const hotkeys = joined
		.toLowerCase()
		.split(delimiter)
		.filter((key) => !(key.includes(splitKey) && key.includes(sequenceSplitKey)))
		.map((key) => parseHotkey(key, splitKey, sequenceSplitKey, options.useKey ?? true))
	let sequence: string[] = []
	let sequenceTimer: ReturnType<typeof setTimeout> | undefined
	let firedSinceKeyup = false

	const handle = (event: KeyboardEvent, isKeyUp: boolean) => {
		if (targetMatches(event, FORM_TAGS) && !targetMatches(event, options.enableOnFormTags ?? false)) {
			return
		}
		if (
			event.target instanceof HTMLElement &&
			event.target.isContentEditable &&
			options.enableOnContentEditable !== true
		) {
			return
		}
		for (const hotkey of hotkeys) {
			if (hotkey.isSequence) {
				sequenceTimer = setTimeout(() => {
					sequence = []
				}, options.sequenceTimeoutMs ?? DEFAULT_SEQUENCE_TIMEOUT_MS)
				const pressed = hotkey.useKey ? event.key : mapCode(event.code)
				if (MODIFIERS.includes(pressed.toLowerCase())) {
					continue
				}
				sequence.push(pressed)
				if (pressed !== hotkey.keys[sequence.length - 1]) {
					sequence = []
					clearTimeout(sequenceTimer)
					continue
				}
				if (sequence.length === hotkey.keys.length) {
					emit(pressOf(event, hotkey))
					clearTimeout(sequenceTimer)
					sequence = []
				}
				continue
			}
			if (!matches(event, hotkey, options.ignoreModifiers === true) && !hotkey.keys.includes('*')) {
				continue
			}
			if (options.ignoreEventWhen?.(event) === true || (isKeyUp && firedSinceKeyup)) {
				continue
			}
			if (
				options.preventDefault === true ||
				(typeof options.preventDefault === 'function' && options.preventDefault(event))
			) {
				event.preventDefault()
			}
			if (options.stopPropagation === true) {
				event.stopPropagation()
			}
			emit(pressOf(event, hotkey))
			if (!isKeyUp) {
				firedSinceKeyup = true
			}
		}
	}
	const onKeyDown = (event: KeyboardEvent) => {
		if (
			event.code !== undefined &&
			((options.keydown === undefined && options.keyup !== true) || options.keydown === true)
		) {
			handle(event, false)
		}
	}
	const onKeyUp = (event: KeyboardEvent) => {
		if (event.code !== undefined) {
			firedSinceKeyup = false
			if (options.keyup === true) {
				handle(event, true)
			}
		}
	}
	document.addEventListener('keyup', onKeyUp, options.eventListenerOptions)
	document.addEventListener('keydown', onKeyDown, options.eventListenerOptions)
	return () => {
		document.removeEventListener('keyup', onKeyUp, options.eventListenerOptions)
		document.removeEventListener('keydown', onKeyDown, options.eventListenerOptions)
		clearTimeout(sequenceTimer)
	}
}

// `useHotkeys(keys, callback, options)`: a press per matching key event, while the options' scopes are active.
// Declare the Subscription only while the hook was `enabled`. Key it on what the options depend on.
//   model.open && Subscription.make('hotkey:close', hotkeyStream('escape', { scopes: [HOTKEY_SCOPES.X] }).pipe(Stream.map(() => Message.PressedEscape())))
export const hotkeyStream = (keys: Keys, options: HotkeyOptions = {}): Stream.Stream<HotkeyPress> =>
	bridgeStream(HotkeyScopesBridge).pipe(
		Stream.map((context) => context.activeScopes),
		Stream.changes,
		Stream.switchMap((activeScopes) =>
			scopesActive(activeScopes, options.scopes)
				? Stream.callback<HotkeyPress>((queue) =>
						Effect.acquireRelease(
							Effect.sync(() =>
								listen(keys, options, (press) => {
									Queue.offerUnsafe(queue, press)
								}),
							),
							(stop) => Effect.sync(stop),
						),
					)
				: Stream.never,
		),
	)

const isTextEntryHotkey = (keys: Keys): boolean =>
	(typeof keys === 'string' ? [keys] : keys)
		.flatMap((key) => key.split(','))
		.some((alternative) => {
			const normalized = alternative.trim().toLowerCase()
			return !['ctrl+', 'meta+', 'mod+', 'alt+'].some((modifier) => normalized.includes(modifier))
		})

const areaOwns = (area: FocusedArea | readonly FocusedArea[] | undefined): boolean => {
	if (area === undefined) {
		return true
	}
	const focused = useFocusStore.getState().focusedArea
	return typeof area === 'string' ? focused === area : area.includes(focused)
}

export interface AppHotkeyOptions extends HotkeyOptions {
	// Restrict this registration to its spatial keyboard owner.
	readonly area?: FocusedArea | readonly FocusedArea[] | undefined
}

// `useAppHotkeys(keys, callback, options)`: platform keys resolved, text-producing keys never leave an editable,
// and an `area` names the registration's spatial owner. Rejections and fires are recorded for the hotkey debugger.
export const appHotkeyStream = (keys: Keys, options: AppHotkeyOptions = {}): Stream.Stream<HotkeyPress> => {
	const platformKeys = resolvePlatformHotkeys(keys)
	const guardEditable = isTextEntryHotkey(platformKeys)
	const keyLabel = hotkeyDebugLabel(platformKeys)
	const { area, ignoreEventWhen, preventDefault, ...rest } = options
	const rejection = (event: KeyboardEvent): string | null => {
		if (!areaOwns(area)) {
			return `area is ${useFocusStore.getState().focusedArea}`
		}
		if (ignoreEventWhen?.(event) === true) {
			return 'caller ignoreEventWhen'
		}
		if (guardEditable && (eventHasEditableTarget(event) || editableHasDomFocus(event.view?.document ?? document))) {
			return 'editable owns DOM focus'
		}
		return null
	}
	return hotkeyStream(platformKeys, {
		...rest,
		ignoreEventWhen: (event) => {
			const reason = rejection(event)
			if (reason !== null) {
				recordHotkeyDebugEvent({ key: keyLabel, outcome: 'rejected', reason, event })
				return true
			}
			return false
		},
		preventDefault: (event) => {
			recordHotkeyDebugEvent({ key: keyLabel, outcome: 'fired', reason: 'accepted', event })
			return preventDefault === true || (typeof preventDefault === 'function' && preventDefault(event))
		},
	})
}

// `<HotkeyScopeBoundary scope=... isActive=...>`: the scope is active for as long as the Subscription is declared
// (declare it only while `isActive`). It emits nothing.
//   Subscription.make('scope', hotkeyScopeStream({ scope: HOTKEY_SCOPES.X, componentName: 'X' }))
export const hotkeyScopeStream = (input: {
	readonly scope: HotkeyScope
	readonly rootScopeDisabled?: boolean | undefined
	readonly shadowScopes?: readonly HotkeyScope[] | undefined
	readonly componentName?: string | undefined
}): Stream.Stream<never> =>
	heldStream({
		hold: () => {
			const { enableScope, disableScope, activeScopes } = readBridge(HotkeyScopesBridge)
			const rootScopeDisabled = input.rootScopeDisabled === true
			const id = crypto.randomUUID()
			scopeManager.push({
				id,
				scope: input.scope,
				rootDisabled: rootScopeDisabled,
				shadowScopes: input.shadowScopes,
				timestamp: Date.now(),
				component: input.componentName,
			})
			for (const active of activeScopes) {
				if (active !== '*' && !(active === HOTKEY_SCOPES.ROOT && !rootScopeDisabled)) {
					disableScope(active)
				}
			}
			input.shadowScopes?.forEach(disableScope)
			enableScope(input.scope)
			if (!rootScopeDisabled) {
				enableScope(HOTKEY_SCOPES.ROOT)
			}
			return () => {
				// Deferred as the React boundary deferred it, so a boundary mounting in the same tick is on the stack first.
				setTimeout(() => {
					const scopes = readBridge(HotkeyScopesBridge)
					scopeManager.remove(id)
					scopes.disableScope(input.scope)
					const top = scopeManager.getStack().at(-1)
					if (top === undefined) {
						scopes.enableScope(HOTKEY_SCOPES.ROOT)
						return
					}
					top.shadowScopes?.forEach(scopes.disableScope)
					scopes.enableScope(top.scope)
					if (!top.rootDisabled) {
						scopes.enableScope(HOTKEY_SCOPES.ROOT)
					}
				}, 0)
			}
		},
	})
