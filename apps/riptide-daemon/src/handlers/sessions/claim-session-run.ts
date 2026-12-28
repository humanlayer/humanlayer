import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { lstat, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { promisify } from 'node:util'

import { SESSION_RUN_OCCUPIED_STATUSES } from '@humanlayer/riptide-api-contract/daemon/sessions/update'
import { isLaunchableCodingAgent } from '@humanlayer/schemas/coding-agent'

import type { DaemonServices } from '@/agents/claudecode/types'
import type { SessionChangeMessage } from '@/collections/types'
import { sessionCapacity } from '@/lib/memory-pressure'
import { storageAdmission } from '@/lib/storage-pressure'
import logger from '@/logger'

const git = promisify(execFile)
const occupiedStatuses = new Set<string>(SESSION_RUN_OCCUPIED_STATUSES)

export async function inspectWorktree(session: { id: string; working_directory: string }) {
	const directory = session.working_directory
	const homeDirectory = directory.startsWith('~/') ? process.env.HOME || homedir() : undefined
	// Keep the original spelling so realpath rejects traversal and symlink aliases.
	const cwd = homeDirectory ? homeDirectory + directory.slice(1) : directory
	try {
		if ((await realpath(cwd)) !== cwd) return undefined
		const dependencies = await lstat(join(cwd, 'node_modules')).catch((error) => {
			if (error?.code !== 'ENOENT') throw error
		})
		if (dependencies?.isSymbolicLink()) return undefined
		const { stdout } = await git(
			'git',
			['rev-parse', '--show-toplevel', '--git-dir', '--symbolic-full-name', 'HEAD'],
			{ cwd, timeout: 5_000 },
		)
		const [root, gitDir, ref] = stdout.trimEnd().split('\n')
		const prefix = 'refs/heads/'
		if (root === cwd && gitDir?.includes('/.git/worktrees/') && ref?.startsWith(prefix))
			return { sessionId: session.id, path: cwd, homeDirectory, branch: ref.slice(prefix.length) }
	} catch {
		// Unknown workspaces may still run alone.
	}
	return undefined
}

export function usesSessionRunAdmission(agent: string | null) {
	return isLaunchableCodingAgent(agent) && process.env.HUMANLAYER_PARALLEL_ADMISSION === '1'
}

/** Wait in the existing launch/continue fiber. No board task is promoted by admission. */
export async function claimSessionRun(input: {
	session: Pick<SessionChangeMessage['value'], 'id' | 'task_id' | 'status' | 'num_events' | 'coding_agent'>
	services: DaemonServices
	signal?: AbortSignal
}) {
	const { session, services } = input
	const { status, coding_agent: codingAgent } = session
	if (!isLaunchableCodingAgent(codingAgent)) return
	if (status !== 'ready_for_launch' && status !== 'waiting_for_workspace' && status !== 'resuming') return
	const shutdown = services.shutdown.getShutdownSignal()
	const signal = input.signal ? AbortSignal.any([input.signal, shutdown]) : shutdown
	// Retries of a committed request keep the same identity, competing fibers never share it.
	const attempt = { attemptId: randomUUID(), numEvents: session.num_events }
	const storageRoot = process.env.HUMANLAYER_STORAGE_ROOT
	const release = (claimed: boolean) =>
		services.orpc.sessions.update({ sessionId: session.id, runRelease: { ...attempt, claimed } })
	const hasInterrupt = (row: SessionChangeMessage['value'] | undefined) =>
		row?.status === 'interrupt_requested' && !row.archived && row.num_events === session.num_events
	let lastWait: string | undefined
	while (!signal.aborted) {
		const latest = services.collections.sessions.get(session.id)
		if (hasInterrupt(latest) && status === 'resuming') {
			await release(false)
			return
		}
		if (
			!latest ||
			latest.coding_agent !== codingAgent ||
			latest.archived ||
			latest.status !== status ||
			latest.num_events !== session.num_events
		)
			return
		const storage = storageRoot ? storageAdmission(storageRoot) : undefined
		const capacity = await sessionCapacity(storage)
		const peers =
			capacity > 1
				? services.collections.sessions.toArray
						.filter((row) => row.id !== session.id && occupiedStatuses.has(row.status))
						.slice(0, 2)
				: []
		const proofs = capacity > 1 ? await Promise.all([latest, ...peers].map(inspectWorktree)) : []
		if (signal.aborted) return
		const result = await services.orpc.sessions.update({
			sessionId: session.id,
			runClaim: {
				codingAgent,
				status,
				...attempt,
				capacity,
				writerCapacity: capacity || 1,
				worktrees: proofs.filter((proof) => proof !== undefined),
			},
		})
		const interrupted = hasInterrupt(services.collections.sessions.get(session.id))
		if (result.runClaim === 'claimed') {
			if (signal.aborted || interrupted) {
				await release(true)
				return
			}
			// A synced collection can lag an interrupt committed after the claim.
			const probe = await services.orpc.sessions.update({
				sessionId: session.id,
				runStart: { ...attempt, probe: true },
			})
			if (probe.runClaim !== 'claimed' || signal.aborted) {
				await release(true)
				return
			}
			logger.info(
				{
					sessionId: session.id,
					taskId: session.task_id,
					agent: latest.coding_agent,
					configuredModel: latest.model,
					configuredEffort: latest.effort,
				},
				'Session run claimed',
			)
			return { session: latest, attempt }
		}
		if (result.runClaim && (interrupted || result.runClaim === 'stale')) {
			// The RPC may see the interrupt before the sync collection does. The API checks the
			// generation and only acknowledges an interrupt, never a running or launching row.
			await release(false)
			return
		}
		// A mixed-version API can omit the admission result. Never execute without a claim.
		if (!result.runClaim || result.runClaim === 'started') return
		let reason: string = result.runClaim
		if (storage?.blocked) reason = `storage-${storage.blocked}`
		else if (reason === 'worker-limit' && capacity < 3)
			reason = storage?.constrained ? 'storage-constrained' : `memory-limit-${capacity}`
		if (reason !== lastWait) {
			logger.info({ sessionId: session.id, taskId: session.task_id, reason }, 'Session run waiting for admission')
			lastWait = reason
		}
		await setTimeout(5_000, undefined, { signal }).catch((error) => {
			if (!signal.aborted) throw error
		})
	}
}

/** Call only after the interrupt subscription exists. Never rely on the lagging collection for authorization. */
export async function startAdmittedRun(
	services: DaemonServices,
	sessionId: string,
	attempt: { attemptId: string; numEvents: number },
) {
	const response = await services.orpc.sessions.update({ sessionId, runStart: { ...attempt, probe: false } })
	if (response.runClaim === 'started') return true
	await services.orpc.sessions.update({ sessionId, runRelease: { ...attempt, claimed: true } })
	return false
}
