import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

import { coalesceSamples, processTable, signalVerified, type Identity } from './process-table'

export interface CommandResult {
	stdout: string
	stderr: string
	exitCode: number
	timedOut: boolean
	aborted: boolean
	ownedChildrenExited?: boolean
}

/** Track ancestry, not process groups: compilers can create groups of their own. */
export async function runOwnedCommand(
	command: string | readonly [string, ...string[]],
	options: {
		cwd: string
		env?: NodeJS.ProcessEnv
		timeout: number
		signal?: AbortSignal
		beforeSpawn?: () => Promise<void>
		confirmChildrenExited?: boolean
	},
): Promise<CommandResult> {
	options.signal?.throwIfAborted()
	// Fail closed before launching work if ownership cannot be inspected on this host.
	await processTable()
	await options.beforeSpawn?.()
	options.signal?.throwIfAborted()
	const [program, ...args] = typeof command === 'string' ? (['bash', '-c', command] as const) : command
	const child = spawn(program, args, {
		cwd: options.cwd,
		env: { ...process.env, ...options.env },
		stdio: ['ignore', 'pipe', 'pipe'],
	})
	let stdout = ''
	let stderr = ''
	child.stdout.on('data', (chunk) => {
		stdout += chunk.toString()
	})
	child.stderr.on('data', (chunk) => {
		stderr += chunk.toString()
	})
	const exited = new Promise<number>((resolve, reject) => {
		child.once('error', reject)
		child.once('exit', (code) => resolve(code ?? -1))
	})
	void exited.catch(() => {})
	const owned = new Map<number, Identity>()
	let root: Identity | undefined
	async function discover() {
		const table = await processTable()
		if (!root && child.exitCode === null && child.signalCode === null) {
			root = table.find((entry) => entry.pid === child.pid && entry.parent === process.pid)
			if (root) owned.set(root.pid, root)
		}
		let added = true
		while (added) {
			added = false
			for (const entry of table) {
				const parent = owned.get(entry.parent)
				if (
					entry.pid > 1 &&
					entry.pid !== process.pid &&
					!owned.has(entry.pid) &&
					parent &&
					table.some((p) => p.pid === parent.pid && p.started === parent.started)
				) {
					owned.set(entry.pid, entry)
					added = true
				}
			}
		}
		return table.filter((entry) => owned.get(entry.pid)?.started === entry.started)
	}
	const sample = coalesceSamples(discover)
	let timedOut = false
	let aborted = false
	let cleanup: Promise<void> | undefined
	let cleanupError: unknown
	const terminate = (reason: 'timeout' | 'abort') => {
		if (cleanup) return
		timedOut = reason === 'timeout'
		aborted = reason === 'abort'
		clearInterval(poll)
		cleanup = (async () => {
			// Never suspend the tree. A failed inspection, a missed deadline or a daemon
			// crash must not strand a stopped compiler. Revalidate every identity in
			// the OS helper, including known descendants whose parent has since exited.
			const refresh = async () => {
				try {
					return (await sample()).filter((entry) => !entry.state.startsWith('Z'))
				} catch (error) {
					cleanupError ??= error
					return undefined
				}
			}
			const send = async (signal: 'SIGTERM' | 'SIGKILL') => {
				try {
					await signalVerified(Array.from(owned.values()).reverse(), signal)
				} catch (error) {
					cleanupError ??= error
				}
			}
			await refresh()
			await send('SIGTERM')
			await delay(300)
			const deadline = Date.now() + 2_000
			do {
				const live = await refresh()
				if (live?.length === 0 && (child.exitCode !== null || child.signalCode !== null)) return
				await send('SIGKILL')
				// The direct child handle remains available when inspection fails
				// before we ever receive a verified ancestry snapshot.
				if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
				await delay(50)
			} while (Date.now() < deadline)
			const remaining = await refresh()
			if (remaining?.length !== 0 || (child.exitCode === null && child.signalCode === null))
				throw new Error('Could not verify owned process cleanup', { cause: cleanupError })
		})().catch((error) => {
			cleanupError = error
			if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
		})
	}
	const poll = setInterval(() => {
		void sample().catch((error) => {
			cleanupError = error
			terminate('abort')
		})
	}, 50)
	const timer = setTimeout(() => terminate('timeout'), options.timeout)
	const onAbort = () => terminate('abort')
	options.signal?.addEventListener('abort', onAbort, { once: true })
	if (options.signal?.aborted) onAbort()
	try {
		await sample()
		const exitCode = await exited
		await cleanup
		if (cleanupError) throw cleanupError
		let ownedChildrenExited: boolean | undefined
		if (options.confirmChildrenExited) {
			ownedChildrenExited = await sample()
				.then((entries) => entries.every((entry) => entry.state.startsWith('Z')))
				.catch(() => false)
		}
		return { stdout, stderr, exitCode: timedOut || aborted ? -1 : exitCode, timedOut, aborted, ownedChildrenExited }
	} catch (error) {
		terminate('abort')
		await cleanup
		await exited.catch(() => {})
		throw error
	} finally {
		clearTimeout(timer)
		clearInterval(poll)
		options.signal?.removeEventListener('abort', onAbort)
		child.stdout.destroy()
		child.stderr.destroy()
	}
}
