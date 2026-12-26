import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile, realpath, writeFile } from 'node:fs/promises'
import { promisify } from 'node:util'

import z from 'zod/v4'

import { verificationScratch } from '@/lib/storage-lifecycle'
import { tryStorage } from '@/lib/storage-pressure'

import { runOwnedCommand } from './owned-process'
import { prepareBunVerification } from './verification-bun'

const exec = promisify(execFile)
const queues = new Map<string, Promise<void>>()

function evidenceName(task: string) {
	return `humanlayer-verification-${createHash('sha256').update(task).digest('hex').slice(0, 16)}.json`
}

/** Share one verification lane across admitted tasks. Ordinary tools bypass the queue. */
export async function serialVerification<T>(checkout: string, signal: AbortSignal, run: () => Promise<T>): Promise<T> {
	const key = process.env.HUMANLAYER_PARALLEL_ADMISSION === '1' ? 'daemon' : checkout
	const previous = queues.get(key) ?? Promise.resolve()
	let release = () => {}
	const tail = new Promise<void>((resolve) => {
		release = resolve
	})
	const queued = previous.then(() => tail)
	queues.set(key, queued)
	void queued.then(() => {
		if (queues.get(key) === queued) queues.delete(key)
	})
	try {
		await new Promise<void>((resolve, reject) => {
			const onAbort = () => {
				signal.removeEventListener('abort', onAbort)
				reject(signal.reason)
			}
			signal.addEventListener('abort', onAbort, { once: true })
			void previous.then(() => {
				signal.removeEventListener('abort', onAbort)
				resolve()
			})
			if (signal.aborted) onAbort()
		})
		signal.throwIfAborted()
		return await run()
	} finally {
		release()
	}
}

const evidenceSchema = z.object({
	command: z.string(),
	scope: z.string(),
	cwd: z.string(),
	revision: z.string(),
	finding: z.string(),
	session: z.string(),
	passed: z.boolean(),
	timedOut: z.boolean(),
	aborted: z.boolean(),
	exitCode: z.number(),
	completedAt: z.string(),
	dependencies: z.literal('humanlayer-bun').optional(),
})
export type VerificationEvidence = z.infer<typeof evidenceSchema>

export function canReuseVerification(
	evidence: VerificationEvidence,
	input: {
		command: string
		scope: string
		cwd: string
		revision: string
		finding: string
		clean: boolean
		dependencies?: 'humanlayer-bun'
	},
): boolean {
	return (
		input.clean &&
		evidence.passed &&
		!evidence.timedOut &&
		!evidence.aborted &&
		evidence.exitCode === 0 &&
		evidence.command === input.command &&
		evidence.dependencies === input.dependencies &&
		evidence.scope === input.scope &&
		evidence.cwd === input.cwd &&
		evidence.revision === input.revision &&
		evidence.finding === input.finding
	)
}

async function git(cwd: string, args: string[]) {
	return (await exec('git', args, { cwd, timeout: 5_000, maxBuffer: 4 * 1024 * 1024 })).stdout.trim()
}

export async function verificationHandoff(cwd: string, task: string): Promise<string> {
	try {
		const revision = await git(cwd, ['rev-parse', 'HEAD'])
		const clean = !(await git(cwd, ['status', '--porcelain', '--untracked-files=all']))
		const path = await git(cwd, ['rev-parse', '--path-format=absolute', '--git-path', evidenceName(task)])
		const records = evidenceSchema.array().parse(JSON.parse(await readFile(path, 'utf8')))
		return `Implementation verification evidence (current HEAD=${revision}, clean=${clean}). These are recorded outcomes, not independent QA. Reuse only matching successful evidence after checking for new findings; use execution=verification to revalidate eligibility. Never promote failures or stale/dirty evidence to passes.\n${JSON.stringify(records)}`
	} catch {
		return 'Implementation verification evidence is unavailable. Do not infer successful checks or repeat full monorepo suites by default; report the gap and run only necessary affected checks.'
	}
}

export async function executeVerification(input: {
	command: string
	scope: string
	finding: string
	cwd: string
	timeout: number
	signal: AbortSignal
	env: NodeJS.ProcessEnv
	task: string
	session: string
	allowReuse: boolean
	onVerificationFailure?: () => void
	workspace?: string
	dependencies?: 'humanlayer-bun'
}): Promise<string> {
	const cwd = await realpath(input.cwd)
	const root = await git(cwd, ['rev-parse', '--show-toplevel'])
	return serialVerification(root, input.signal, async () => {
		const revision = await git(cwd, ['rev-parse', 'HEAD'])
		const clean = !(await git(cwd, ['status', '--porcelain', '--untracked-files=all']))
		const path = await git(cwd, ['rev-parse', '--path-format=absolute', '--git-path', evidenceName(input.task)])
		let records: VerificationEvidence[] = []
		try {
			records = evidenceSchema.array().parse(JSON.parse(await readFile(path, 'utf8')))
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
		}
		const identity = {
			command: input.command,
			scope: input.scope,
			cwd,
			revision,
			finding: input.finding,
			clean,
			dependencies: input.dependencies,
		}
		const previous = records.findLast(
			(record) => record.command === input.command && record.scope === input.scope && record.cwd === cwd,
		)
		if (input.allowReuse && previous && canReuseVerification(previous, identity)) {
			return `Reused successful verification evidence: ${JSON.stringify(previous)}`
		}
		// Invalidate before execution: spawn errors and interrupted daemon runs must not
		// leave an older success available for the next PR handoff.
		records = records.filter(
			(record) => !(record.command === input.command && record.scope === input.scope && record.cwd === cwd),
		)
		const pending: VerificationEvidence = {
			command: input.command,
			scope: input.scope,
			cwd,
			revision,
			finding: input.finding,
			session: input.session,
			passed: false,
			timedOut: false,
			aborted: false,
			exitCode: -1,
			completedAt: new Date().toISOString(),
			dependencies: input.dependencies,
		}
		const storageRoot = process.env.HUMANLAYER_STORAGE_ROOT
		const permit = storageRoot ? tryStorage(storageRoot) : undefined
		if (permit?.blocked) {
			return `Verification deferred (${permit.blocked}). No command ran. Wait for storage capacity before retrying. Do not use ordinary execution to bypass this check.`
		}
		let result: Awaited<ReturnType<typeof runOwnedCommand>> | undefined
		let scratch: Awaited<ReturnType<typeof verificationScratch>> | undefined
		let warning = ''
		let retireDependencies: (() => Promise<void>) | undefined
		let retainedDependencies = false
		try {
			if (storageRoot) scratch = await verificationScratch(storageRoot, input.task)
			const env = { ...input.env }
			if (scratch)
				Object.assign(env, { TMPDIR: scratch.directory, TMP: scratch.directory, TEMP: scratch.directory })
			if (permit?.constrained)
				Object.assign(env, {
					HUMANLAYER_VERIFICATION_CONCURRENCY: '1',
					CARGO_BUILD_JOBS: '1',
					RAYON_NUM_THREADS: '1',
					GOMAXPROCS: '1',
					CMAKE_BUILD_PARALLEL_LEVEL: '1',
				})
			await writeFile(path, JSON.stringify([...records, pending], null, 2))
			const deadline = Date.now() + input.timeout
			if (input.dependencies) {
				const owner = process.env.HUMANLAYER_VERIFICATION_BUN_OWNER
				if (
					!scratch ||
					!owner ||
					!input.workspace ||
					(await git(await realpath(input.workspace), ['rev-parse', '--show-toplevel'])) !== root
				)
					return 'Managed Bun verification deferred. It requires a local task checkout and storage configuration.'
				try {
					const setup = await prepareBunVerification(root, cwd, owner, scratch.directory, input.signal, clean)
					if (setup) {
						const install = await runOwnedCommand(setup.command, {
							cwd: root,
							env,
							timeout: Math.max(1, deadline - Date.now()),
							signal: input.signal,
							beforeSpawn: () => setup.beforeInstall(),
							confirmChildrenExited: true,
						})
						if (
							install.exitCode !== 0 ||
							install.timedOut ||
							install.aborted ||
							!install.ownedChildrenExited
						)
							return 'Managed Bun dependency installation did not finish. Review retained output before retrying.'
						if (
							(await git(cwd, ['rev-parse', 'HEAD'])) !== revision ||
							(await git(cwd, ['status', '--porcelain', '--untracked-files=all']))
						)
							return 'Managed Bun verification deferred. Checkout inputs changed during dependency preparation.'
						retireDependencies = await setup.finishedInstall()
					}
				} catch (error) {
					if (input.signal.aborted) throw error
					return (
						'Managed Bun verification deferred. ' +
						(error instanceof Error ? error.message.split('\n')[0] : 'Dependency preparation failed.')
					)
				}
			}
			if (Date.now() >= deadline)
				return 'Verification deferred. Dependency preparation exhausted the check timeout.'
			result = await runOwnedCommand(input.command, {
				cwd,
				env,
				timeout: deadline - Date.now(),
				signal: input.signal,
				confirmChildrenExited: !!retireDependencies,
			})
			// A dirty checkout invalidates reuse but does not make a successful check fail.
			if (!result.aborted && !input.signal.aborted && (result.exitCode !== 0 || result.timedOut))
				input.onVerificationFailure?.()
			if (
				retireDependencies &&
				result.exitCode === 0 &&
				result.ownedChildrenExited &&
				!result.aborted &&
				!result.timedOut &&
				!input.signal.aborted &&
				(await git(cwd, ['rev-parse', 'HEAD'])) === revision &&
				!(await git(cwd, ['status', '--porcelain', '--untracked-files=all']))
			) {
				try {
					await retireDependencies()
				} catch {
					retainedDependencies = true
					warning = '\nManaged dependencies retained because cleanup could not be verified.'
				}
			}
		} finally {
			if (scratch) {
				try {
					await scratch.finish(
						!retainedDependencies &&
							result?.exitCode === 0 &&
							!result.aborted &&
							!result.timedOut &&
							!input.signal.aborted,
					)
				} catch {
					warning += '\nCould not confirm scratch cleanup. Review the retained verification directory.'
				}
			}
			permit?.release()
		}
		const unchanged =
			revision === (await git(cwd, ['rev-parse', 'HEAD'])) &&
			!(await git(cwd, ['status', '--porcelain', '--untracked-files=all']))
		const evidence: VerificationEvidence = {
			command: input.command,
			scope: input.scope,
			cwd,
			revision,
			finding: input.finding,
			session: input.session,
			passed: clean && unchanged && result.exitCode === 0 && !result.timedOut && !result.aborted,
			timedOut: result.timedOut,
			aborted: result.aborted,
			exitCode: result.exitCode,
			completedAt: new Date().toISOString(),
			dependencies: input.dependencies,
		}
		await writeFile(path, JSON.stringify([...records, evidence], null, 2))
		return `Exit code: ${result.exitCode}\n${result.stdout}\nSTDERR: ${result.stderr}\nVerification evidence: ${JSON.stringify(evidence)}${warning}`
	})
}
