import { lstatSync, readFileSync, statfsSync } from 'node:fs'
import { isAbsolute } from 'node:path'

import { Config, Effect } from 'effect'

const GB = 1_000_000_000

export function storageLevel(bytes: number) {
	if (!Number.isFinite(bytes) || bytes < 0) return 'unavailable'
	if (bytes < 30 * GB) return 'emergency'
	if (bytes < 60 * GB) return 'critical'
	if (bytes < 100 * GB) return 'constrained'
	return bytes < 140 * GB ? 'watch' : 'normal'
}

export function forecastRisk(path = process.env.HUMANLAYER_STORAGE_STATUS) {
	if (!path || !isAbsolute(path)) return false
	try {
		const file = lstatSync(path)
		if (!file.isFile() || file.size > 1_048_576) return false
		const status = JSON.parse(readFileSync(path, 'utf8'))
		const hours = status.capacity?.hours_to_full
		const age = Date.now() / 1000 - status.observed_at_epoch
		return (
			typeof status.observed_at_epoch === 'number' &&
			age >= 0 &&
			age <= 7200 &&
			typeof hours === 'number' &&
			hours >= 0 &&
			hours < 24
		)
	} catch {
		// Optional Sentinel data can only reduce concurrency. Local capacity always wins.
		return false
	}
}

function freeBytes(root: string) {
	try {
		if (!isAbsolute(root) || !lstatSync(root).isDirectory()) return NaN
		const fs = statfsSync(root)
		return fs.bavail * fs.bsize
	} catch {
		return NaN
	}
}

// Synchronous check and reservation prevent parallel admissions within a daemon.
let active = 0
let constrainedActive = false
export function storageAdmission(root: string, available = freeBytes(root), forecast = forecastRisk()) {
	const level = storageLevel(available)
	if (level === 'critical' || level === 'emergency' || level === 'unavailable')
		return { blocked: level, constrained: undefined } as const
	const constrained = level === 'constrained' || forecast
	if (constrainedActive || active >= (constrained ? 1 : 2))
		return { blocked: 'busy', constrained: undefined } as const
	return { blocked: undefined, constrained } as const
}

type StoragePermit =
	| { blocked: NonNullable<ReturnType<typeof storageAdmission>['blocked']>; constrained?: never; release?: never }
	| { blocked?: never; constrained: boolean; release: () => void }

export function tryStorage(root: string, available = freeBytes(root), forecast = forecastRisk()): StoragePermit {
	const admission = storageAdmission(root, available, forecast)
	if (admission.blocked) return { blocked: admission.blocked }
	const { constrained } = admission
	active++
	constrainedActive = constrained
	let released = false
	return {
		constrained,
		release: () => {
			if (released) return
			active--
			if (constrained) constrainedActive = false
			released = true
		},
	}
}

/** Wait outside the uninterruptible acquisition. Archiving a task cancels the wait. */
export function withWorkspaceCapacity<A, E, R>(stage: Effect.Effect<A, E, R>) {
	return Effect.gen(function* () {
		const root = yield* Config.String('HUMANLAYER_STORAGE_ROOT').pipe(Config.withDefault(''), Effect.orDie)
		if (!root) return yield* stage
		let lastReason: string | undefined
		while (true) {
			const result = yield* Effect.acquireUseRelease(
				Effect.sync(() => tryStorage(root)),
				(value): Effect.Effect<{ result: A } | { blocked: string }, E, R> =>
					value.release
						? Effect.map(stage, (result) => ({ result }) as const)
						: Effect.succeed({ blocked: value.blocked } as const),
				(value) => Effect.sync(() => value.release?.()),
			)
			if ('result' in result) return result.result
			if (lastReason !== result.blocked) {
				lastReason = result.blocked
				yield* Effect.logWarning('Workspace setup waiting for storage capacity').pipe(
					Effect.annotateLogs({ storage_state: lastReason }),
				)
			}
			yield* Effect.sleep(result.blocked === 'busy' ? '1 second' : '1 minute')
		}
	})
}
