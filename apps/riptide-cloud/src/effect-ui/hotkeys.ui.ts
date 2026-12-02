import type { Keys } from '@humanlayer/react-hotkeys-hook'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { heldStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Queue, Stream } from 'effect'

import { scopeManager } from '@/hooks/hotkeys/scopeManager'
import { HOTKEY_SCOPES, type HotkeyScope } from '@/hooks/hotkeys/scopes'

import { HotkeyScopesBridge } from './bridge-keys'

// `useHotkeys` / `HotkeyScopeBoundary` without React: the matching rules of @humanlayer/react-hotkeys-hook 5.4.0
// (its `useHotkeys` effect, with its defaults: `useKey`, `+` between keys, `>` in a sequence, `,` between
// alternatives, a 1 s sequence timeout), as Streams for Subscriptions. Copied from riptide-ui's kit, trimmed to what
// cloud uses: no focus areas, platform keys or debug recording, and no chord of two or more non-modifier keys.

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

// The hook's `enabled: false` is not an option: declare the Subscription only while the hook was enabled.
export interface HotkeyOptions {
	// Fires only while one of these scopes is active (or the wildcard `*` is). No scopes: always.
	readonly scopes?: string | readonly string[] | undefined
	// By default a key pressed in a form field (input, textarea, select, or an element with one of those roles) is ignored.
	readonly enableOnFormTags?: readonly (FormTag | Uppercase<FormTag>)[] | boolean | undefined
	// By default a key pressed in a contenteditable element is ignored.
	readonly enableOnContentEditable?: boolean | undefined
	// Decided from the event alone: the stream can't ask the Model. Gate on the Model by not declaring the Subscription.
	readonly ignoreEventWhen?: ((event: KeyboardEvent) => boolean) | undefined
	// As in the hook, a completed sequence (`g>g`) is never prevented.
	readonly preventDefault?: boolean | ((event: KeyboardEvent) => boolean) | undefined
	// The hook's callbacks sometimes called `event.stopPropagation()`: say so here, the message can't.
	readonly stopPropagation?: boolean | undefined
	// Fire on keyup (and not on keydown unless `keydown: true`). Default: keydown only.
	readonly keyup?: boolean | undefined
	readonly keydown?: boolean | undefined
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

const SPLIT_KEY = '+'
const SEQUENCE_SPLIT_KEY = '>'
const DELIMITER = ','
const SEQUENCE_TIMEOUT_MS = 1000

const mapCode = (key: string) => (ALIASES.get(key.trim()) ?? key.trim()).toLowerCase().replace(/key|digit|numpad/, '')

interface ParsedHotkey {
	readonly alt: boolean
	readonly ctrl: boolean
	readonly shift: boolean
	readonly meta: boolean
	readonly mod: boolean
	readonly keys: readonly string[]
	readonly isSequence: boolean
	readonly hotkey: string
}

const parseHotkey = (input: string): ParsedHotkey => {
	const hotkey = input.trim()
	const isSequence = hotkey.includes(SEQUENCE_SPLIT_KEY)
	const parts = hotkey
		.toLocaleLowerCase()
		.split(isSequence ? SEQUENCE_SPLIT_KEY : SPLIT_KEY)
		.map(mapCode)
	const keys = parts.filter((part) => !MODIFIERS.includes(part))
	if (!isSequence && keys.length > 1) {
		throw new Error(
			`hotkeyStream: "${hotkey}" presses several non-modifier keys at once, which cloud's kit does not support.`,
		)
	}
	return {
		alt: parts.includes('alt'),
		ctrl: parts.includes('ctrl') || parts.includes('control'),
		shift: parts.includes('shift'),
		meta: parts.includes('meta'),
		mod: parts.includes('mod'),
		keys,
		isSequence,
		hotkey,
	}
}

const parseKeys = (keys: Keys): readonly ParsedHotkey[] =>
	(typeof keys === 'string' ? keys : keys.join(DELIMITER))
		.toLowerCase()
		.split(DELIMITER)
		.filter((key) => !(key.includes(SPLIT_KEY) && key.includes(SEQUENCE_SPLIT_KEY)))
		.map(parseHotkey)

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

// The hook's scope rule: no scopes always fires; scopes fire when one is active or the wildcard is.
export const scopesActive = (active: readonly string[], scopes: string | readonly string[] | undefined): boolean => {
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

const modifiersMatch = (event: KeyboardEvent, hotkey: ParsedHotkey, code: string): boolean => {
	const { alt, meta, mod, shift, ctrl } = hotkey
	if ((alt !== event.altKey && code !== 'alt') || (shift !== event.shiftKey && code !== 'shift')) {
		return false
	}
	if (mod) {
		return event.metaKey || event.ctrlKey
	}
	return (
		(meta === event.metaKey || code === 'meta' || code === 'os') &&
		(ctrl === event.ctrlKey || code === 'ctrl' || code === 'control')
	)
}

// The hook's match with `useKey` (its default): the typed key decides, the modifiers must be exactly those named.
const matches = (event: KeyboardEvent, hotkey: ParsedHotkey): boolean => {
	const code = mapCode(event.code)
	if (!modifiersMatch(event, hotkey, code)) {
		return false
	}
	const { keys } = hotkey
	if (keys.length === 0) {
		return true
	}
	return (event.altKey && keys.includes(code)) || keys.includes(typedKeyOf(event))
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

const shouldPrevent = (event: KeyboardEvent, preventDefault: HotkeyOptions['preventDefault']) =>
	preventDefault === true || (typeof preventDefault === 'function' && preventDefault(event))

const listen = (hotkeys: readonly ParsedHotkey[], options: HotkeyOptions, emit: (press: HotkeyPress) => void) => {
	let sequence: string[] = []
	let sequenceTimer: ReturnType<typeof setTimeout> | undefined
	let firedSinceKeyup = false

	const handleSequence = (event: KeyboardEvent, hotkey: ParsedHotkey) => {
		sequenceTimer = setTimeout(() => {
			sequence = []
		}, SEQUENCE_TIMEOUT_MS)
		const pressed = event.key
		if (MODIFIERS.includes(pressed.toLowerCase())) {
			return
		}
		sequence.push(pressed)
		if (pressed !== hotkey.keys[sequence.length - 1]) {
			sequence = []
			clearTimeout(sequenceTimer)
			return
		}
		if (sequence.length === hotkey.keys.length) {
			emit(pressOf(event, hotkey))
			clearTimeout(sequenceTimer)
			sequence = []
		}
	}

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
				handleSequence(event, hotkey)
				continue
			}
			if (!matches(event, hotkey) && !hotkey.keys.includes('*')) {
				continue
			}
			if (options.ignoreEventWhen?.(event) === true || (isKeyUp && firedSinceKeyup)) {
				continue
			}
			if (shouldPrevent(event, options.preventDefault)) {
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
	document.addEventListener('keyup', onKeyUp)
	document.addEventListener('keydown', onKeyDown)
	return () => {
		document.removeEventListener('keyup', onKeyUp)
		document.removeEventListener('keydown', onKeyDown)
		clearTimeout(sequenceTimer)
	}
}

// `useHotkeys(keys, callback, options)`: a press per matching key event on the document, while the options' scopes
// are active (read from `HotkeyScopesBridge`). Declare the Subscription only while the hook was `enabled`, and key it
// on what that depends on; what the callback did with the event goes in the options (`preventDefault`, `stopPropagation`).
//   model.isPreviewable && Subscription.make('hotkey:fullscreen', hotkeyStream('f', { scopes: [HOTKEY_SCOPES.ARTIFACT_DETAIL], preventDefault: true }).pipe(Stream.map(() => Message.PressedFullscreen())))
export const hotkeyStream = (keys: Keys, options: HotkeyOptions = {}): Stream.Stream<HotkeyPress> => {
	const hotkeys = parseKeys(keys)
	return bridgeStream(HotkeyScopesBridge).pipe(
		Stream.map((context) => context.activeScopes),
		Stream.changes,
		Stream.switchMap((activeScopes) =>
			scopesActive(activeScopes, options.scopes)
				? Stream.callback<HotkeyPress>((queue) =>
						Effect.acquireRelease(
							Effect.sync(() =>
								listen(hotkeys, options, (press) => {
									Queue.offerUnsafe(queue, press)
								}),
							),
							(stop) => Effect.sync(stop),
						),
					)
				: Stream.never,
		),
	)
}

// `<HotkeyScopeBoundary scope=... isActive=... rootScopeDisabled=...>`: the scope is active for as long as the
// Subscription is declared (declare it only while `isActive`). It emits nothing.
//   Subscription.make('scope', hotkeyScopeStream({ scope: HOTKEY_SCOPES.TASKS_LIST, componentName: 'TasksListPage' }))
export const hotkeyScopeStream = (input: {
	readonly scope: HotkeyScope
	readonly rootScopeDisabled?: boolean | undefined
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
				timestamp: Date.now(),
				component: input.componentName,
			})
			for (const active of activeScopes) {
				if (active !== '*' && !(active === HOTKEY_SCOPES.ROOT && !rootScopeDisabled)) {
					disableScope(active)
				}
			}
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
					scopes.enableScope(top.scope)
					if (!top.rootDisabled) {
						scopes.enableScope(HOTKEY_SCOPES.ROOT)
					}
				}, 0)
			}
		},
	})
