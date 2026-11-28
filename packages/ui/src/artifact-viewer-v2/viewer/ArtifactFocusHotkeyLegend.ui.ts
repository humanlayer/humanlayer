import type { Html } from '@effect/ui/html'
import {
	ArrowDown,
	ArrowLeft,
	ArrowRight,
	ArrowUp,
	ChevronsLeft,
	ChevronsRight,
	MessageSquare,
	SquareCheck,
	Trash2,
	type IconNode,
} from 'lucide'

import { Icon } from '../../effect-ui/icon'

/**
 * One legend entry: the keycap letter plus either a glyph icon or a short text
 * label describing what the key does at the keyboard-focused block.
 */
interface FocusHotkeyItem {
	readonly key: string
	readonly icon?: readonly [name: string, node: IconNode]
	readonly label?: string
}

// Order mirrors the reviewer's hand position: navigation, document jumps, then review verdicts, comment, and undo.
const FOCUS_HOTKEYS: readonly FocusHotkeyItem[] = [
	{ key: 'j', icon: ['ArrowUp', ArrowUp] },
	{ key: 'k', icon: ['ArrowDown', ArrowDown] },
	{ key: 'l', icon: ['ArrowRight', ArrowRight] },
	{ key: 'h', icon: ['ArrowLeft', ArrowLeft] },
	{ key: 'gg', label: 'top' },
	{ key: 'G', label: 'bottom' },
	{ key: 'a', icon: ['SquareCheck', SquareCheck] },
	{ key: 'd', icon: ['Trash2', Trash2] },
	{ key: 'c', icon: ['MessageSquare', MessageSquare] },
	{ key: 'z', label: 'undo' },
]

const HotkeyGlyph = <Msg>(h: Html.H<Msg>, item: FocusHotkeyItem) =>
	item.icon
		? Icon(h, item.icon[0], item.icon[1], { class: 'artifact-viewer-v2-focus-hotkey-icon' })
		: h.span.class('artifact-viewer-v2-focus-hotkey-label').children(item.label)

/**
 * A small legend that rides the reading column's right margin, vertically
 * centred on the keyboard-focused block, to remind the reader what the review
 * keys do without covering the text they are on. The shortcut list is
 * decorative, while the toggle remains available to pointer and keyboard users.
 */
export const ArtifactFocusHotkeyLegend = <Msg>(
	h: Html.H<Msg>,
	input: { readonly collapsed: boolean; readonly onToggle?: (() => Msg) | undefined },
) => {
	const toggleLabel = input.collapsed
		? 'Show artifact review shortcuts (x)'
		: 'Collapse artifact review shortcuts (x)'
	const onToggle = input.onToggle
	// With no `onToggle` the handler yields no message, which is a click that does nothing.
	const toggleClick = () => onToggle?.()

	return (
		h.div
			.attr('data-artifact-focus-hotkey-rail', '')
			.class('artifact-viewer-v2-focus-hotkeys')
			// Handlers on the root keep these events from reaching ancestors: the host gives each event to the innermost element with a handler.
			.on('pointermove', () => undefined)
			.on('pointerdown', () => undefined)
			.on('click', () => undefined)
			.children(
				input.collapsed
					? h.button
								.attrs({ type: 'button' })
								.class('artifact-viewer-v2-focus-hotkey-toggle artifact-viewer-v2-focus-hotkey-toggle-collapsed')
								.attr('aria-label', toggleLabel)
								.attr('title', toggleLabel)
								.on('click', toggleClick)
								.children(Icon(h, 'ChevronsLeft', ChevronsLeft, { class: 'artifact-viewer-v2-focus-hotkey-icon' }))
					: [
							h.div
								.key('items')
								.attr('aria-hidden', 'true')
								.class('contents')
								.children(
									FOCUS_HOTKEYS.map((item) =>
										h.div
											.key(item.key)
											.class('artifact-viewer-v2-focus-hotkey')
											.children(h.kbd.class('artifact-viewer-v2-focus-hotkey-key').children(item.key), HotkeyGlyph(h, item)),
									),
								),
							h.button
									.key('toggle')
									.attrs({ type: 'button' })
									.class('artifact-viewer-v2-focus-hotkey artifact-viewer-v2-focus-hotkey-toggle')
									.attr('aria-label', toggleLabel)
									.attr('title', toggleLabel)
									.on('click', toggleClick)
									.children(
										h.kbd.attr('aria-hidden', 'true').class('artifact-viewer-v2-focus-hotkey-key').children('x'),
										Icon(h, 'ChevronsRight', ChevronsRight, { class: 'artifact-viewer-v2-focus-hotkey-icon' }),
									),
						],
			)
	)
}
