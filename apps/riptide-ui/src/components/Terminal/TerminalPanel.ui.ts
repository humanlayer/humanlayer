import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { ThemeBridge } from '@humanlayer/ui/effect-ui/PublishBridge'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Queue, Schema, Stream } from 'effect'
import { RotateCcw, Terminal as TerminalIcon, X } from 'lucide'
import { toast } from 'sonner'

import { appHotkeyStream, hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { TerminalSession, TerminalSessionEvent } from '@/hooks/terminal/useTerminalSession.ui'

const MIN_HEIGHT = 100
const MAX_HEIGHT_PERCENT = 0.8
const DEFAULT_HEIGHT = 256

/**
 * Terminal theme that matches the application's color scheme.
 * Reads colors from CSS custom properties with sensible fallbacks.
 */
function buildTerminalTheme() {
	const get = (varName: string, fallback: string): string => {
		if (typeof document === 'undefined') return fallback
		const value = getComputedStyle(document.documentElement).getPropertyValue(varName).trim()
		return value || fallback
	}

	const background = get('--terminal-bg', '#1e1e2e')
	const foreground = get('--terminal-fg', '#cdd6f4')

	return {
		background,
		foreground,
		cursor: foreground,
		cursorAccent: background,
		selectionBackground: get('--terminal-selection', '#45475a'),
		selectionForeground: foreground,
		black: get('--terminal-color-0', '#45475a'),
		red: get('--terminal-color-1', '#f38ba8'),
		green: get('--terminal-color-2', '#a6e3a1'),
		yellow: get('--terminal-color-3', '#f9e2af'),
		blue: get('--terminal-color-4', '#89b4fa'),
		magenta: get('--terminal-color-5', '#f5c2e7'),
		cyan: get('--terminal-color-6', '#94e2d5'),
		white: get('--terminal-color-7', '#bac2de'),
		brightBlack: get('--terminal-color-8', '#585b70'),
		brightRed: get('--terminal-color-9', '#f38ba8'),
		brightGreen: get('--terminal-color-10', '#a6e3a1'),
		brightYellow: get('--terminal-color-11', '#f9e2af'),
		brightBlue: get('--terminal-color-12', '#89b4fa'),
		brightMagenta: get('--terminal-color-13', '#f5c2e7'),
		brightCyan: get('--terminal-color-14', '#94e2d5'),
		brightWhite: get('--terminal-color-15', '#a6adc8'),
	}
}

// What `useLocalStorage<number>(`terminal-height-${storageKey}`, DEFAULT_HEIGHT)` did: the JSON under the key, `initial`
// written when nothing is stored, and every write announced as a `storage` event so each reader of the key follows.
const heightKeyOf = (storageKey: string) => `terminal-height-${storageKey}`

const readStoredHeight = (key: string): string | null => {
	try {
		return window.localStorage.getItem(key)
	} catch {
		return null
	}
}

const writeStoredHeight = (key: string, height: number) => {
	try {
		const raw = JSON.stringify(height)
		window.localStorage.setItem(key, raw)
		window.dispatchEvent(new StorageEvent('storage', { key, newValue: raw }))
	} catch {
		// Storage is blocked; there is nothing to persist.
	}
}

const parseHeight = (raw: string | null): number => {
	if (raw === null) {
		return DEFAULT_HEIGHT
	}
	try {
		const parsed: unknown = JSON.parse(raw)
		return typeof parsed === 'number' ? parsed : DEFAULT_HEIGHT
	} catch {
		return DEFAULT_HEIGHT
	}
}

const heightStream = (storageKey: string): Stream.Stream<number> =>
	Stream.suspend(() => {
		const key = heightKeyOf(storageKey)
		if (readStoredHeight(key) === null) {
			writeStoredHeight(key, DEFAULT_HEIGHT)
		}
		return storeStream({
			subscribe: (changed) => {
				window.addEventListener('storage', changed)
				return () => window.removeEventListener('storage', changed)
			},
			read: () => readStoredHeight(key),
		}).pipe(Stream.map(parseHeight))
	})

const TerminalOpenFailure = Schema.NullOr(Schema.String)

const NotifyExited = Command.make(
	'app/terminal/NotifyExited',
	{ args: { code: Schema.NullOr(Schema.Number) } },
	({ code }) =>
		Effect.sync(() => {
			toast.info('Terminal process exited', {
				description: code !== null ? `Exit code: ${code}` : 'Process terminated',
			})
		}).pipe(Effect.as(Component.noop)),
)

// `message` is the failure's text, or null when the desktop app is not there to open a terminal.
const NotifyOpenFailed = Command.make(
	'app/terminal/NotifyOpenFailed',
	{ args: { message: TerminalOpenFailure } },
	({ message }) =>
		Effect.sync(() => {
			if (message === null) {
				toast.error('Failed to create terminal', {
					description: 'Terminal is only available in the desktop app',
				})
			} else {
				toast.error('Could not open terminal', { description: message })
			}
		}).pipe(Effect.as(Component.noop)),
)

const WriteHeight = Command.make(
	'app/terminal/WriteHeight',
	{ args: { storageKey: Schema.String, height: Schema.Number } },
	({ storageKey, height }) =>
		Effect.sync(() => writeStoredHeight(heightKeyOf(storageKey), height)).pipe(Effect.as(Component.noop)),
)

// ---------------------------------------------------------------------------
// Header and viewport for one terminal
// ---------------------------------------------------------------------------

export const TerminalBodyEvents = UiSchema.TaggedEnum({ RequestedClose: {} })

const TerminalBodyMessage = UiSchema.TaggedEnum({
	ClickedRestart: {},
	ClickedClose: {},
	LoadedTerminal: {},
	ChangedConnecting: { value: Schema.Boolean },
	ExitedTerminal: { code: Schema.NullOr(Schema.Number) },
	UnavailableTerminal: {},
	FailedTerminal: { message: Schema.String },
})

const terminalMessageOf = TerminalSessionEvent.$match({
	Loaded: () => TerminalBodyMessage.LoadedTerminal(),
	Connecting: ({ value }) => TerminalBodyMessage.ChangedConnecting({ value }),
	Exited: ({ code }) => TerminalBodyMessage.ExitedTerminal({ code }),
	OpenFailed: ({ error }) =>
		error.kind === 'unavailable'
			? TerminalBodyMessage.UnavailableTerminal()
			: TerminalBodyMessage.FailedTerminal({ message: error.message }),
})

/**
 * Header and viewport for one terminal. The panel keys it by storage key and theme, so xterm is rebuilt for each.
 * `restartCount` is raised to restart the shell; the theme is read once, when the body mounts.
 */
const TerminalBody = Html.component({
	name: 'TerminalBody',
	props: Schema.Struct({
		storageKey: Schema.String,
		workingDirectory: Schema.String,
		initialInput: Schema.optional(Schema.String),
		embedded: Schema.Boolean,
		fillHeight: Schema.Boolean,
		height: Schema.Number,
	}),
	model: Schema.Struct({
		isLoading: Schema.Boolean,
		isConnecting: Schema.Boolean,
		restartCount: Schema.Number,
		theme: opaque<ReturnType<typeof buildTerminalTheme>>(),
	}),
	message: TerminalBodyMessage,
	events: TerminalBodyEvents,
	restore: false,
}).make({
	init: () => ({ isLoading: true, isConnecting: false, restartCount: 0, theme: buildTerminalTheme() }),
	update: {
		ClickedRestart: ($) => $.evolve({ restartCount: (count) => count + 1 }),
		ClickedClose: ($) => $.emit(TerminalBodyEvents.RequestedClose()),
		LoadedTerminal: ($) => $.evolve({ isLoading: false }),
		ChangedConnecting: ($, { value }) => $.evolve({ isConnecting: value }),
		ExitedTerminal: ($, { code }) => $.run(NotifyExited.make({ code })).emit(TerminalBodyEvents.RequestedClose()),
		UnavailableTerminal: ($) => $.run(NotifyOpenFailed.make({ message: null })),
		FailedTerminal: ($, { message }) => $.run(NotifyOpenFailed.make({ message })),
	},
	view: (h, model) => {
		const { storageKey, workingDirectory, initialInput, embedded, fillHeight, height } = h.props
		const { theme } = model
		return h.div
			.class(
				fillHeight
					? 'h-full rounded-lg border bg-background flex flex-col'
					: 'rounded-lg border bg-background flex flex-col',
			)
			.children(
				// Header
				h.div
					.class('flex items-center justify-between px-3 py-1.5 border-b bg-muted/30 flex-shrink-0')
					.children(
						h.div
							.class('flex items-center gap-2 text-sm text-muted-foreground')
							.children(
								Icon(h, 'Terminal', TerminalIcon, { class: 'h-4 w-4' }),
								h.span.children('Terminal'),
								model.isConnecting && h.span.class('text-xs').children('(connecting…)'),
							),
						h.div.class('flex items-center').children(
							Tooltip(h, {
								key: 'restart',
								props: {},
								view: (tooltip) =>
									TooltipTrigger(
										tooltip,
										Button(h, { variant: 'ghost', size: 'icon', class: 'w-5 h-5' })
											.attr('aria-label', 'Restart terminal')
											.on('click', TerminalBodyMessage.ClickedRestart()),
									).children(
										Icon(h, 'RotateCcw', RotateCcw, { class: 'w-2.5 h-2.5' }),
										TooltipContent(h, tooltip, { children: [h.p.children('Restart terminal')] }),
									),
							}),
							Tooltip(h, {
								key: 'close',
								props: {},
								view: (tooltip) =>
									TooltipTrigger(
										tooltip,
										Button(h, { variant: 'ghost', size: 'icon', class: 'w-5 h-5' })
											.attr('aria-label', embedded ? 'Close' : 'Close terminal')
											.on('click', TerminalBodyMessage.ClickedClose()),
									).children(
										Icon(h, 'X', X, { class: 'w-3 h-3' }),
										TooltipContent(h, tooltip, {
											children: [
												h.p
													.class('flex items-center gap-1')
													.children(
														embedded
															? 'Close'
															: ['Close terminal ', KeyboardShortcut(h).children('⌘+J')],
													),
											],
										}),
									),
							}),
						),
					),
				h.div
					.class(fillHeight ? 'relative min-h-0 flex-1 overflow-hidden' : 'relative overflow-hidden')
					.style({ height: fillHeight ? '100%' : `${height}px`, backgroundColor: theme.background })
					.children(
						// The keys keep the terminal's element, and its mount, in place when the overlay goes.
						model.isLoading &&
							h.div
								.key('loading')
								.class('absolute inset-0 flex items-center justify-center z-10')
								.style({ backgroundColor: theme.background })
								.children(
									SyncGridAnimation(h, {
										variant: 'snake',
										size: 'md',
										speed: 120,
										class: 'text-muted-foreground',
									}),
									h.span.class('ml-2 text-muted-foreground').children('Loading terminal…'),
								),
						h.div
							.key('terminal')
							.style({
								visibility: model.isLoading ? 'hidden' : 'visible',
								width: '100%',
								height: '100%',
								overflow: 'hidden',
								backgroundColor: theme.background,
							})
							.onMount(
								TerminalSession({
									storageKey,
									workingDirectory,
									initialInput,
									embedded,
									theme,
									restartCount: model.restartCount,
								}).pipe(Mount.map(terminalMessageOf)),
							),
					),
			)
	},
})

// ---------------------------------------------------------------------------
// The panel: drag handle, hotkey scope, stored height
// ---------------------------------------------------------------------------

export const TerminalPanelProps = Schema.Struct({
	/** Key used for localStorage height persistence (e.g. sessionId or `task-${taskId}`) */
	storageKey: Schema.String,
	/** Working directory to spawn PTY in */
	workingDirectory: Schema.String,
	/** Input to send after a newly created PTY starts */
	initialInput: Schema.optional(Schema.String),
	/** Embedded terminals fill their container and do not expose task-terminal chrome/resize/hotkeys */
	embedded: Schema.optional(Schema.Boolean),
	/** Fill the parent's height instead of a fixed-pixel panel with its own drag handle. Defaults to `embedded`. */
	fillHeight: Schema.optional(Schema.Boolean),
	/** Whether the panel is open */
	isOpen: Schema.Boolean,
})

// `onClose` and `onOpen`: the panel asks, and its parent decides whether `isOpen` changes.
export const TerminalPanelEvents = UiSchema.TaggedEnum({ RequestedClose: {}, RequestedOpen: {} })

const TerminalPanelMessage = UiSchema.TaggedEnum({
	ChangedHeight: { height: Schema.Number },
	ChangedAppTheme: { appTheme: Schema.String },
	PressedResizeHandle: { clientY: Schema.Number },
	MovedResizeHandle: { clientY: Schema.Number, viewportHeight: Schema.Number },
	ReleasedResizeHandle: {},
	PressedCloseShortcut: {},
	RequestedCloseTerminalBody: {},
})

// The handle's pointer work: it captures the pointer on press, so the drag goes on outside the handle, and reports the
// press, each move of a captured pointer and the release. `update` does the arithmetic.
const TrackResizeHandle = Mount.makeStream('TrackResizeHandle', { args: {} }, (node: HTMLElement) =>
	Stream.callback<typeof TerminalPanelMessage.Type>(
		Effect.fnUntraced(function* (queue) {
			const offer = (message: typeof TerminalPanelMessage.Type) => {
				Queue.offerUnsafe(queue, message)
			}
			const onPointerDown = (event: PointerEvent) => {
				event.preventDefault()
				node.setPointerCapture(event.pointerId)
				offer(TerminalPanelMessage.PressedResizeHandle({ clientY: event.clientY }))
			}
			const onPointerMove = (event: PointerEvent) => {
				if (node.hasPointerCapture(event.pointerId)) {
					offer(
						TerminalPanelMessage.MovedResizeHandle({
							clientY: event.clientY,
							viewportHeight: window.innerHeight,
						}),
					)
				}
			}
			const onPointerEnd = (event: PointerEvent) => {
				if (node.hasPointerCapture(event.pointerId)) {
					node.releasePointerCapture(event.pointerId)
				}
				offer(TerminalPanelMessage.ReleasedResizeHandle())
			}
			yield* Effect.acquireRelease(
				Effect.sync(() => {
					node.addEventListener('pointerdown', onPointerDown)
					node.addEventListener('pointermove', onPointerMove)
					node.addEventListener('pointerup', onPointerEnd)
					node.addEventListener('pointercancel', onPointerEnd)
				}),
				() =>
					Effect.sync(() => {
						node.removeEventListener('pointerdown', onPointerDown)
						node.removeEventListener('pointermove', onPointerMove)
						node.removeEventListener('pointerup', onPointerEnd)
						node.removeEventListener('pointercancel', onPointerEnd)
					}),
			)
		}),
	),
)

const isFillHeight = (props: { readonly embedded?: boolean | undefined; readonly fillHeight?: boolean | undefined }) =>
	props.fillHeight ?? props.embedded ?? false

// Draw it as `TerminalPanel(h, { props: { storageKey, workingDirectory, isOpen }, onEmit: { RequestedClose: () => msg, RequestedOpen: () => msg } })`.
export const TerminalPanel = Html.component({
	name: 'TerminalPanel',
	props: TerminalPanelProps,
	model: Schema.Struct({
		height: Schema.Number,
		isDragging: Schema.Boolean,
		dragStartY: Schema.Number,
		dragStartHeight: Schema.Number,
		appTheme: Schema.String,
	}),
	message: TerminalPanelMessage,
	events: TerminalPanelEvents,
	restore: false,
}).make({
	init: ({ props }) => ({
		height: parseHeight(readStoredHeight(heightKeyOf(props.storageKey))),
		isDragging: false,
		dragStartY: 0,
		dragStartHeight: 0,
		appTheme: readBridge(ThemeBridge)?.theme ?? '',
	}),
	update: {
		ChangedHeight: ($, { height }) => $.evolve({ height }),
		ChangedAppTheme: ($, { appTheme }) => $.evolve({ appTheme }),
		PressedResizeHandle: ($, { clientY }) =>
			isFillHeight($.props)
				? $.model
				: $.evolve({
						isDragging: true,
						dragStartY: clientY,
						dragStartHeight: $.props.isOpen ? $.model.height : 0,
					}),
		MovedResizeHandle: ($, { clientY, viewportHeight }) => {
			if (!$.model.isDragging || isFillHeight($.props)) {
				return $.model
			}
			const rawHeight = $.model.dragStartHeight + ($.model.dragStartY - clientY)
			const { storageKey, isOpen } = $.props

			if (rawHeight < MIN_HEIGHT) {
				return isOpen
					? $.evolve({ height: MIN_HEIGHT })
							.run(WriteHeight.make({ storageKey, height: MIN_HEIGHT }))
							.emit(TerminalPanelEvents.RequestedClose())
					: $.model
			}

			const height = Math.min(viewportHeight * MAX_HEIGHT_PERCENT, rawHeight)
			const resized = $.evolve({ height }).run(WriteHeight.make({ storageKey, height }))
			return isOpen ? resized : resized.emit(TerminalPanelEvents.RequestedOpen())
		},
		ReleasedResizeHandle: ($) => $.evolve({ isDragging: false }),
		PressedCloseShortcut: ($) => $.emit(TerminalPanelEvents.RequestedClose()),
		RequestedCloseTerminalBody: ($) => $.emit(TerminalPanelEvents.RequestedClose()),
	},
	subscriptions: ({ props }) => [
		Subscription.make('height', [props.storageKey], ([storageKey]) =>
			heightStream(storageKey).pipe(Stream.map((height) => TerminalPanelMessage.ChangedHeight({ height }))),
		),
		Subscription.make(
			'app-theme',
			bridgeStream(ThemeBridge).pipe(
				Stream.map((context) => TerminalPanelMessage.ChangedAppTheme({ appTheme: context?.theme ?? '' })),
			),
		),
		// The boundary wrapped the open terminal, except an embedded one.
		props.isOpen &&
			props.embedded !== true &&
			Subscription.make(
				'scope',
				hotkeyScopeStream({ scope: HOTKEY_SCOPES.TERMINAL, componentName: 'TerminalPanel' }),
			),
		// Cmd+J to close terminal (scoped to TERMINAL so it fires when terminal has focus)
		props.isOpen &&
			props.embedded !== true &&
			Subscription.make(
				'close-shortcut',
				appHotkeyStream('mod+j', {
					scopes: [HOTKEY_SCOPES.TERMINAL],
					preventDefault: true,
					enableOnFormTags: true,
					enableOnContentEditable: true,
				}).pipe(Stream.map(() => TerminalPanelMessage.PressedCloseShortcut())),
			),
	],
	view: (h, model) => {
		const { storageKey, workingDirectory, initialInput, isOpen } = h.props
		const embedded = h.props.embedded ?? false
		const fillHeight = isFillHeight(h.props)
		return h.div.class(fillHeight ? 'min-h-0 flex-1' : 'flex-shrink-0').children(
			!fillHeight &&
				!embedded &&
				h.div
					.key('resize-handle')
					.attrs({ 'data-slot': 'resizable-handle', 'aria-orientation': 'horizontal' })
					.class(
						'relative flex h-4 w-full cursor-row-resize items-center justify-center bg-transparent outline-hidden',
					)
					.onMount(TrackResizeHandle().pipe(Mount.map((message) => message)))
					.children(
						h.div.class(
							'z-10 flex h-1 w-8 shrink-0 rounded-none bg-muted-foreground/50 transition-[background-color] [[data-slot=resizable-handle]:hover_&]:bg-muted-foreground [[data-slot=resizable-handle]:active_&]:bg-primary',
						),
					),
			isOpen &&
				TerminalBody(h, {
					key: `${storageKey}:${model.appTheme}`,
					props: { storageKey, workingDirectory, initialInput, embedded, fillHeight, height: model.height },
					onEmit: { RequestedClose: () => TerminalPanelMessage.RequestedCloseTerminalBody() },
				}),
		)
	},
})
