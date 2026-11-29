import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import type { ITheme } from '@xterm/xterm'
import { Effect, Queue, Schema, Stream } from 'effect'
import { RotateCcw, X } from 'lucide'

import { TerminalSession, TerminalSessionEvent } from '@/hooks/terminal/useTerminalSession.ui'
import { shortPath } from '@/minimalist/lib/format'
import { shortcutHint } from '@/minimalist/lib/shortcuts'

const HEIGHT_KEY = 'hl-min-terminal-h'
const DEFAULT_HEIGHT = 260
const MIN_HEIGHT = 120
const STEP = 16

/** The sidebar surface and GitHub's ANSI colors, matching the minimalist code colors. */
const THEMES: Record<'light' | 'dark', ITheme> = {
	light: {
		background: '#f7f7f8',
		foreground: '#1a1c1f',
		cursor: '#1a1c1f',
		cursorAccent: '#f7f7f8',
		selectionBackground: 'rgba(0, 102, 255, 0.16)',
		black: '#24292f',
		red: '#cf222e',
		green: '#116329',
		yellow: '#4d2d00',
		blue: '#0969da',
		magenta: '#8250df',
		cyan: '#1b7c83',
		white: '#6e7781',
		brightBlack: '#57606a',
		brightRed: '#a40e26',
		brightGreen: '#1a7f37',
		brightYellow: '#633c01',
		brightBlue: '#218bff',
		brightMagenta: '#a475f9',
		brightCyan: '#3192aa',
		brightWhite: '#8c959f',
	},
	dark: {
		background: '#1f1f1f',
		foreground: '#f5f5f5',
		cursor: '#f5f5f5',
		cursorAccent: '#1f1f1f',
		selectionBackground: 'rgba(64, 140, 255, 0.34)',
		black: '#484f58',
		red: '#ff7b72',
		green: '#3fb950',
		yellow: '#d29922',
		blue: '#58a6ff',
		magenta: '#bc8cff',
		cyan: '#39c5cf',
		white: '#b1bac4',
		brightBlack: '#6e7681',
		brightRed: '#ffa198',
		brightGreen: '#56d364',
		brightYellow: '#e3b341',
		brightBlue: '#79c0ff',
		brightMagenta: '#d2a8ff',
		brightCyan: '#56d4dd',
		brightWhite: '#ffffff',
	},
}

function storedHeight(): number {
	try {
		const value = Number(localStorage.getItem(HEIGHT_KEY))
		return value >= MIN_HEIGHT ? value : DEFAULT_HEIGHT
	} catch {
		return DEFAULT_HEIGHT
	}
}

function saveHeight(height: number | null) {
	try {
		if (height === null) {
			localStorage.removeItem(HEIGHT_KEY)
		} else {
			localStorage.setItem(HEIGHT_KEY, String(height))
		}
	} catch {
		// The height still applies for this visit when the browser blocks storage.
	}
}

const clampHeight = (height: number) => Math.round(Math.min(window.innerHeight * 0.7, Math.max(MIN_HEIGHT, height)))

// Pointer drag with capture, arrow keys and double-click all need the element, the minimalist root above it and a
// conditional preventDefault, so they are one mount. It reports each height the panel takes.
const TrackTerminalResize = Mount.makeStream(
	'TrackTerminalResize',
	{ args: { height: Schema.Number } },
	(handle: HTMLElement, args, changes) =>
		Stream.callback<number>(
			Effect.fnUntraced(function* (queue) {
				let height = args.height
				yield* Stream.runForEach(changes, (next) =>
					Effect.sync(() => {
						height = next.height
					}),
				).pipe(Effect.forkScoped)

				const onPointerDown = (event: PointerEvent) => {
					if (event.button !== 0) {
						return
					}
					event.preventDefault()
					const startY = event.clientY
					const startHeight = height
					let latest = startHeight
					const root = handle.closest<HTMLElement>('.minimalist-ui')
					handle.setPointerCapture(event.pointerId)
					root?.classList.add('pane-resizing')
					const move = (moveEvent: PointerEvent) => {
						latest = clampHeight(startHeight + startY - moveEvent.clientY)
						Queue.offerUnsafe(queue, latest)
					}
					const stop = () => {
						handle.removeEventListener('pointermove', move)
						handle.removeEventListener('pointerup', stop)
						handle.removeEventListener('pointercancel', stop)
						root?.classList.remove('pane-resizing')
						saveHeight(latest)
					}
					handle.addEventListener('pointermove', move)
					handle.addEventListener('pointerup', stop)
					handle.addEventListener('pointercancel', stop)
				}

				const onKeyDown = (event: KeyboardEvent) => {
					if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') {
						return
					}
					event.preventDefault()
					const next = clampHeight(height + (event.key === 'ArrowUp' ? STEP : -STEP))
					Queue.offerUnsafe(queue, next)
					saveHeight(next)
				}

				const onDoubleClick = () => {
					Queue.offerUnsafe(queue, DEFAULT_HEIGHT)
					saveHeight(null)
				}

				yield* Effect.acquireRelease(
					Effect.sync(() => {
						handle.addEventListener('pointerdown', onPointerDown)
						handle.addEventListener('keydown', onKeyDown)
						handle.addEventListener('dblclick', onDoubleClick)
					}),
					() =>
						Effect.sync(() => {
							handle.removeEventListener('pointerdown', onPointerDown)
							handle.removeEventListener('keydown', onKeyDown)
							handle.removeEventListener('dblclick', onDoubleClick)
						}),
				)
			}),
		),
)

const TerminalSectionProps = Schema.Struct({
	storageKey: Schema.String,
	directory: Schema.String,
	dark: Schema.Boolean,
	height: Schema.Number,
})

const TerminalSectionMessage = UiSchema.TaggedEnum({
	ChangedHeight: { height: Schema.Number },
	LoadedTerminal: {},
	ChangedConnecting: { value: Schema.Boolean },
	ExitedShell: { code: Schema.NullOr(Schema.Number) },
	FailedOpen: { unavailable: Schema.Boolean },
	ClickedRestart: {},
	ClickedClose: {},
})

const TerminalSectionEvents = UiSchema.TaggedEnum({
	RequestedHeight: { height: Schema.Number },
	RequestedClose: {},
	RequestedToast: { text: Schema.String },
})

const sessionMessage = (event: TerminalSessionEvent) =>
	TerminalSessionEvent.$match(event, {
		Loaded: () => TerminalSectionMessage.LoadedTerminal(),
		Connecting: ({ value }) => TerminalSectionMessage.ChangedConnecting({ value }),
		Exited: ({ code }) => TerminalSectionMessage.ExitedShell({ code }),
		OpenFailed: ({ error }) => TerminalSectionMessage.FailedOpen({ unavailable: error.kind === 'unavailable' }),
	})

// The panel's frame and its shell, keyed by color scheme: xterm takes its colors once, when it is created, and the
// loading state starts over with it, as React's `TerminalBody` did under the same `section`.
const TerminalSection = Html.component({
	name: 'TerminalSection',
	props: TerminalSectionProps,
	// `restarts` is the mount's `restartCount`: raise it and the shell starts over.
	model: Schema.Struct({ isLoading: Schema.Boolean, isConnecting: Schema.Boolean, restarts: Schema.Number }),
	message: TerminalSectionMessage,
	events: TerminalSectionEvents,
}).make({
	init: () => ({ isLoading: true, isConnecting: false, restarts: 0 }),
	update: {
		ChangedHeight: ($, { height }) => $.emit(TerminalSectionEvents.RequestedHeight({ height })),
		LoadedTerminal: ($) => $.evolve({ isLoading: false }),
		ChangedConnecting: ($, { value }) => $.evolve({ isConnecting: value }),
		ExitedShell: ($, { code }) =>
			$.emit(
				TerminalSectionEvents.RequestedToast({
					text: code === null || code === 0 ? 'The shell exited' : `The shell exited with code ${code}`,
				}),
			).emit(TerminalSectionEvents.RequestedClose()),
		FailedOpen: ($, { unavailable }) =>
			$.emit(
				TerminalSectionEvents.RequestedToast({
					text: unavailable
						? 'Could not open the terminal. It runs only in the desktop app.'
						: 'Could not open the terminal. Check that the working directory still exists, then try again.',
				}),
			).emit(TerminalSectionEvents.RequestedClose()),
		ClickedRestart: ($) => $.evolve({ restarts: (count) => count + 1 }),
		ClickedClose: ($) => $.emit(TerminalSectionEvents.RequestedClose()),
	},
	view: (h, model) => {
		const { storageKey, directory, dark, height } = h.props
		const theme = dark ? THEMES.dark : THEMES.light
		return h.section
			.class('term')
			.style({ height: `${height}px` })
			.attr('aria-label', 'Terminal')
			.children(
				h.div
					.class('term-resize')
					.attrs({
						role: 'separator',
						'aria-orientation': 'horizontal',
						'aria-label': 'Resize terminal',
						'aria-valuemin': String(MIN_HEIGHT),
						'aria-valuenow': String(height),
						tabindex: '0',
						title: 'Drag to resize. Double-click to reset.',
					})
					.onMount(
						TrackTerminalResize({ height }).pipe(
							Mount.map((next) => TerminalSectionMessage.ChangedHeight({ height: next })),
						),
					),
				h.header.class('term-head').children(
					h.span.class('t').children('Terminal'),
					h.span
						.class('meta')
						.attr('title', directory)
						.children(model.isConnecting ? 'Starting…' : shortPath(directory, 40)),
					h.span.class('sp'),
					h.button
						.attrs({ type: 'button', 'aria-label': 'Restart terminal', title: 'Restart terminal' })
						.class('iconbtn')
						.on('click', TerminalSectionMessage.ClickedRestart())
						.children(Icon(h, 'RotateCcw', RotateCcw, { class: 'i sm' })),
					h.button
						.attrs({
							type: 'button',
							'aria-label': 'Close terminal',
							title: `Close terminal ${shortcutHint('terminal')}`,
						})
						.class('iconbtn')
						.on('click', TerminalSectionMessage.ClickedClose())
						.children(Icon(h, 'X', X, { class: 'i sm' })),
				),
				h.div
					.class('term-view')
					.style({ background: theme.background })
					.children(
						h.div
							.class('term-xterm')
							.style({ visibility: model.isLoading ? 'hidden' : 'visible' })
							.onMount(
								TerminalSession({
									storageKey,
									workingDirectory: directory,
									theme,
									fontSize: 12,
									fontFamily: "ui-monospace, 'SF Mono', 'JetBrains Mono', Menlo, monospace",
									restartCount: model.restarts,
								}).pipe(Mount.map(sessionMessage)),
							),
					),
			)
	},
})

export const TerminalPanelProps = Schema.Struct({
	storageKey: Schema.String,
	directory: Schema.String,
	// The minimalist theme resolved against the system's: the caller reads it (`useMinimalistDark`).
	dark: Schema.Boolean,
})
export type TerminalPanelProps = typeof TerminalPanelProps.Type

export const TerminalPanelEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
	RequestedToast: { text: Schema.String },
})

const TerminalPanelMessage = UiSchema.TaggedEnum({
	RequestedHeightSection: { height: Schema.Number },
	RequestedCloseSection: {},
	RequestedToastSection: { text: Schema.String },
})

/**
 * The task's shell, docked under the session. Drag the top edge to resize it. The shell keeps
 * running when the panel closes, so reopening it picks up the same session. Draw it only while it is open:
 *   TerminalPanel(h, { props: { storageKey, directory, dark }, onEmit: { RequestedClose: ..., RequestedToast: ... } })
 */
export const TerminalPanel = Html.component({
	name: 'TerminalPanel',
	props: TerminalPanelProps,
	model: Schema.Struct({ height: Schema.Number }),
	message: TerminalPanelMessage,
	events: TerminalPanelEvents,
}).make({
	init: () => ({ height: storedHeight() }),
	update: {
		RequestedHeightSection: ($, { height }) => $.evolve({ height }),
		RequestedCloseSection: ($) => $.emit(TerminalPanelEvents.RequestedClose()),
		RequestedToastSection: ($, { text }) => $.emit(TerminalPanelEvents.RequestedToast({ text })),
	},
	view: (h, model) => {
		const { storageKey, directory, dark } = h.props
		return TerminalSection(h, {
			key: dark ? 'dark' : 'light',
			props: { storageKey, directory, dark, height: model.height },
			onEmit: {
				RequestedHeight: ({ height }) => TerminalPanelMessage.RequestedHeightSection({ height }),
				RequestedClose: () => TerminalPanelMessage.RequestedCloseSection(),
				RequestedToast: ({ text }) => TerminalPanelMessage.RequestedToastSection({ text }),
			},
		})
	},
})
