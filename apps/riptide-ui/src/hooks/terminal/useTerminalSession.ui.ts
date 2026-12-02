import { Mount } from '@effect/ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { FitAddon } from '@xterm/addon-fit'
import { SerializeAddon } from '@xterm/addon-serialize'
import { WebglAddon } from '@xterm/addon-webgl'

import '@xterm/xterm/css/xterm.css'
import { type ITheme, Terminal } from '@xterm/xterm'
import { Data, Effect, Queue, Schema, Stream } from 'effect'

import { useTerminalRuntimeStore } from '@/hooks/stores/terminalRuntimeStore'
import { useTerminalStore } from '@/hooks/stores/terminalStore'
import {
	attachPty,
	createPty,
	detachPty,
	killPty,
	type PtyEvent,
	resizePty,
	writePty,
} from '@/integrations/desktop/pty'

export type TerminalOpenError = { kind: 'unavailable' } | { kind: 'failed'; message: string }

// `useTerminalSession` as one Mount on the element the terminal fills (`h.div.onMount(TerminalSession({...}))`).
// The hook's state (`isLoading`, `isConnecting`) and callbacks (`onExit`, `onOpenError`) arrive as events: map them
// to messages with `Mount.map`. The component's Model starts with `isLoading: true, isConnecting: false`.
//   Loaded            -> isLoading = false (the first frame fitted the terminal)
//   Connecting(value) -> isConnecting = value
//   Exited(code)      -> the shell exited; its PTY and saved scrollback are already cleared
//   OpenFailed(error) -> the shell could not open
// `restart` is `restartCount`: raise it by one and the terminal clears, kills its shell and starts a new one.
// `theme`, `fontSize`, `fontFamily` and `embedded` are read once on mount: key the element to apply new ones.
export type TerminalSessionEvent = Data.TaggedEnum<{
	Loaded: {}
	Connecting: { readonly value: boolean }
	Exited: { readonly code: number | null }
	OpenFailed: { readonly error: TerminalOpenError }
}>
export const TerminalSessionEvent = Data.taggedEnum<TerminalSessionEvent>()

/** Trailing debounce for container-driven fit/resize so a TUI repaints once, at the final size. */
const RESIZE_DEBOUNCE_MS = 100

const DEFAULT_FONT_FAMILY = 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Monaco, Consolas, monospace'

/** Embedded terminals keep scrollback in memory only; the rest persist it. */
const scrollbackStore = (embedded: boolean) =>
	embedded ? useTerminalRuntimeStore.getState() : useTerminalStore.getState()

interface TerminalSessionArgs {
	readonly storageKey: string
	readonly workingDirectory: string
	readonly initialInput: string | undefined
	readonly embedded: boolean
	readonly theme: ITheme
	readonly fontSize: number
	readonly fontFamily: string
	readonly restartCount: number
}

// The hook's effect and its callbacks, as plain code. Returns the cleanup and a `restart`.
const runTerminalSession = (
	container: HTMLElement,
	initial: TerminalSessionArgs,
	getArgs: () => TerminalSessionArgs,
	emit: (event: TerminalSessionEvent) => void,
): { readonly dispose: () => void; readonly restart: () => Promise<void> } => {
	let terminal: Terminal | null = null
	let channelGeneration = 0
	// Last cols/rows pushed to the PTY; lets us skip redundant (e.g. height-only) resizes.
	let lastSize: { cols: number; rows: number } | null = null
	let ptyId: string | null = null
	let ptyExited = false
	let cancelled = false

	const handleData = (data: string) => {
		const currentPtyId = ptyId
		if (currentPtyId) {
			writePty(currentPtyId, new TextEncoder().encode(data)).catch(() => {
				// Ignore write errors - PTY may have been closed
			})
		}
	}

	// Skip no-op resizes to avoid redundant SIGWINCH signals to programs running in the shell.
	const handleResize = (cols: number, rows: number) => {
		const currentPtyId = ptyId
		if (!currentPtyId) {
			return
		}
		const last = lastSize
		if (last && last.cols === cols && last.rows === rows) {
			return
		}
		lastSize = { cols, rows }
		resizePty(currentPtyId, cols, rows).catch(() => {
			// Ignore resize errors - PTY may have been closed
		})
	}

	const createPtyEventListener = () => {
		const generation = ++channelGeneration
		const { storageKey, embedded } = getArgs()
		return (message: PtyEvent) => {
			if (generation !== channelGeneration) {
				return
			}
			if (message.event === 'output') {
				const data = new Uint8Array(message.data.data)
				if (embedded) {
					useTerminalRuntimeStore.getState().appendPtyOutput(storageKey, data)
				}
				terminal?.write(data)
			} else if (message.event === 'exit') {
				// Clean up dead PTY session (mirrors restart teardown)
				if (ptyId) {
					void killPty(ptyId)
					useTerminalRuntimeStore.getState().clearPty(storageKey)
					ptyId = null
				}
				// Clear saved terminal state so reopening spawns a fresh shell
				scrollbackStore(embedded).clearTerminalState(storageKey)
				ptyExited = true
				emit(TerminalSessionEvent.Exited({ code: message.data.code }))
			}
		}
	}

	const createPtySession = () => {
		if (ptyId) {
			return
		}
		const { storageKey, workingDirectory, initialInput } = getArgs()

		const runtimeStore = useTerminalRuntimeStore.getState()
		const existing = runtimeStore.getPty(storageKey)
		if (existing?.state === 'active') {
			return
		}
		if (!runtimeStore.beginPtyCreate(storageKey)) {
			return
		}

		emit(TerminalSessionEvent.Connecting({ value: true }))

		const onPtyEvent = createPtyEventListener()
		const createGeneration = channelGeneration

		createPty(workingDirectory, onPtyEvent)
			.then(async (id) => {
				if (!id) {
					useTerminalRuntimeStore.getState().clearPty(storageKey)
					emit(TerminalSessionEvent.OpenFailed({ error: { kind: 'unavailable' } }))
					return
				}
				if (createGeneration !== channelGeneration) {
					await killPty(id)
					return
				}

				ptyId = id
				useTerminalRuntimeStore.getState().setPtyActive(storageKey, id)

				// Sync the shell PTY to the terminal's current dimensions.
				if (terminal) {
					lastSize = { cols: terminal.cols, rows: terminal.rows }
					await resizePty(id, terminal.cols, terminal.rows)
				}
				if (initialInput) {
					await writePty(id, new TextEncoder().encode(initialInput))
				}

				// Focus terminal after PTY is created and resized
				setTimeout(() => {
					terminal?.focus()
				}, 50)
			})
			.catch((error) => {
				const message = error instanceof Error ? error.message : String(error)
				useTerminalRuntimeStore.getState().clearPty(storageKey)
				emit(TerminalSessionEvent.OpenFailed({ error: { kind: 'failed', message } }))
			})
			.finally(() => {
				emit(TerminalSessionEvent.Connecting({ value: false }))
			})
	}

	/** Reattach to an existing PTY session. Falls back to creating a new one. */
	const attachToPtySession = (existingPtyId: string) => {
		const { storageKey } = getArgs()
		emit(TerminalSessionEvent.Connecting({ value: true }))

		const onPtyEvent = createPtyEventListener()
		const attachGeneration = channelGeneration

		attachPty(existingPtyId, onPtyEvent)
			.then(async () => {
				if (attachGeneration !== channelGeneration) {
					return
				}

				ptyId = existingPtyId
				useTerminalRuntimeStore.getState().setPtyActive(storageKey, existingPtyId)

				if (terminal) {
					lastSize = { cols: terminal.cols, rows: terminal.rows }
					await resizePty(existingPtyId, terminal.cols, terminal.rows)
				}

				setTimeout(() => {
					terminal?.focus()
				}, 50)
			})
			.catch(() => {
				// PTY no longer exists — clear mapping and create fresh
				useTerminalRuntimeStore.getState().clearPty(storageKey)
				createPtySession()
			})
			.finally(() => {
				emit(TerminalSessionEvent.Connecting({ value: false }))
			})
	}

	/** Clear the buffer, kill the PTY and start a fresh shell. */
	const restart = async () => {
		const current = terminal
		if (!current) {
			return
		}
		const { storageKey, embedded } = getArgs()

		const oldPtyId = ptyId
		channelGeneration += 1
		ptyId = null
		useTerminalRuntimeStore.getState().clearPty(storageKey)
		scrollbackStore(embedded).clearTerminalState(storageKey)

		current.clear()
		current.reset()

		if (oldPtyId) {
			await killPty(oldPtyId)
		}

		createPtySession()
	}

	const { storageKey, embedded, theme, fontSize, fontFamily } = initial

	const term = new Terminal({
		cursorBlink: true,
		cursorStyle: 'block',
		fontSize,
		fontFamily,
		theme,
		cols: 80,
		rows: 24,
		allowTransparency: false,
	})

	const fitAddon = new FitAddon()
	const serializeAddon = new SerializeAddon()
	term.loadAddon(fitAddon)
	term.loadAddon(serializeAddon)

	term.onData(handleData)
	term.open(container)

	try {
		term.loadAddon(new WebglAddon())
	} catch {
		// WebGL not available — fall back to canvas renderer
	}

	terminal = term

	const runtimeBuffer = embedded ? useTerminalRuntimeStore.getState().getPtyBuffer(storageKey) : []
	const saved = embedded ? undefined : useTerminalStore.getState().getTerminalState(storageKey)
	if (runtimeBuffer.length > 0) {
		for (const data of runtimeBuffer) {
			term.write(data)
		}
	} else if (saved?.buffer) {
		if (saved.cols && saved.rows) {
			term.resize(saved.cols, saved.rows)
		}
		term.write(saved.buffer)
	}

	let resizeDebounce: ReturnType<typeof setTimeout> | null = null
	const applyFit = () => {
		if (cancelled) {
			return
		}
		try {
			fitAddon.fit()
			handleResize(term.cols, term.rows)
		} catch {
			// Ignore fit errors during rapid mount/unmount
		}
	}
	const resizeObserver = new ResizeObserver(() => {
		if (resizeDebounce) {
			clearTimeout(resizeDebounce)
		}
		resizeDebounce = setTimeout(applyFit, RESIZE_DEBOUNCE_MS)
	})
	resizeObserver.observe(container)

	const existingPty = useTerminalRuntimeStore.getState().getPty(storageKey)

	requestAnimationFrame(() => {
		if (cancelled || !terminal) {
			return
		}
		try {
			fitAddon.fit()
			handleResize(term.cols, term.rows)
		} catch {
			// Ignore fit errors during rapid mount/unmount
		}
		term.focus()
		emit(TerminalSessionEvent.Loaded())

		if (existingPty?.state === 'active') {
			attachToPtySession(existingPty.ptyId)
		} else {
			createPtySession()
		}
	})

	const dispose = () => {
		cancelled = true
		if (resizeDebounce) {
			clearTimeout(resizeDebounce)
		}
		resizeObserver.disconnect()
		if (!ptyExited) {
			try {
				const buffer = serializeAddon.serialize({ scrollback: 500 })
				if (buffer) {
					scrollbackStore(embedded).setTerminalState(storageKey, {
						buffer,
						cols: term.cols,
						rows: term.rows,
					})
				}
			} catch {
				// Ignore serialization errors during disposal
			}
		}
		if (ptyId) {
			void detachPty(ptyId)
			ptyId = null
		}
		ptyExited = false
		term.dispose()
		terminal = null
	}

	return { dispose, restart }
}

export const TerminalSession = Mount.makeStream(
	'app/terminal/TerminalSession',
	{
		args: {
			storageKey: Schema.String,
			workingDirectory: Schema.String,
			initialInput: Schema.optional(Schema.String),
			embedded: Schema.optional(Schema.Boolean),
			theme: opaque<ITheme>(),
			fontSize: Schema.optional(Schema.Number),
			fontFamily: Schema.optional(Schema.String),
			restartCount: Schema.Number,
		},
	},
	(node: HTMLElement, args, changes) =>
		Stream.callback<TerminalSessionEvent>(
			Effect.fnUntraced(function* (queue) {
				const resolve = (a: typeof args): TerminalSessionArgs => ({
					storageKey: a.storageKey,
					workingDirectory: a.workingDirectory,
					initialInput: a.initialInput,
					embedded: a.embedded ?? false,
					theme: a.theme,
					fontSize: a.fontSize ?? 13,
					fontFamily: a.fontFamily ?? DEFAULT_FONT_FAMILY,
					restartCount: a.restartCount,
				})
				let latest = resolve(args)
				const session = yield* Effect.acquireRelease(
					Effect.sync(() =>
						runTerminalSession(
							node,
							latest,
							() => latest,
							(event) => {
								Queue.offerUnsafe(queue, event)
							},
						),
					),
					(running) => Effect.sync(running.dispose),
				)
				let handledRestarts = latest.restartCount
				yield* Stream.runForEach(changes, (next) =>
					Effect.sync(() => {
						latest = resolve(next)
						if (latest.restartCount !== handledRestarts) {
							handledRestarts = latest.restartCount
							void session.restart()
						}
					}),
				).pipe(Effect.forkScoped)
			}),
		),
)
