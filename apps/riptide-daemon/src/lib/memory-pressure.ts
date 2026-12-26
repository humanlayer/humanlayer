import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { promisify } from 'node:util'

import type { storageAdmission } from './storage-pressure'

const sysctl = promisify(execFile)

async function readPressure(platform: NodeJS.Platform) {
	if (platform === 'darwin') {
		const { stdout } = await sysctl('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], {
			timeout: 1_000,
			maxBuffer: 1024,
		})
		return stdout.trim()
	}
	if (platform === 'linux') return readFile('/proc/meminfo', { encoding: 'utf8', signal: AbortSignal.timeout(1_000) })
	return ''
}

// Recheck on each admission retry. A failed probe serializes new starts without interrupting running work.
export async function sessionCapacity(
	storage: ReturnType<typeof storageAdmission> | undefined,
	platform = process.platform,
	read = readPressure,
): Promise<0 | 1 | 2 | 3> {
	if (storage?.blocked) return 0
	if (storage?.constrained) return 1
	const sample = await read(platform).catch(() => '')
	if (platform === 'darwin') {
		// Darwin reports normal (1), warning (2) or critical (4), independent of file cache size.
		return sample === '1' ? 3 : sample === '2' ? 2 : 1
	}
	if (platform === 'linux') {
		const total = Number(/^MemTotal:[ \t]+(\d+) kB$/m.exec(sample)?.[1])
		const available = Number(/^MemAvailable:[ \t]+(\d+) kB$/m.exec(sample)?.[1])
		if (Number.isSafeInteger(total) && total > 0 && Number.isSafeInteger(available) && available <= total) {
			const fraction = available / total
			return fraction >= 0.25 ? 3 : fraction >= 0.1 ? 2 : 1
		}
	}
	return 1
}
