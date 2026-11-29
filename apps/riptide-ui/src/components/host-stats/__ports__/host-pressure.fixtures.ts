import type { HostProcessGroup } from '@humanlayer/db/tables/online-hosts'

import type { HostPressure } from '@/lib/host-stats'

const GB = 1024 * 1024 * 1024

const base: HostPressure = {
	capturedAt: 0,
	cpuPct: 23,
	cpuLevel: 'ok',
	memPct: 50,
	memLevel: 'ok',
	memUsedBytes: 8 * GB,
	memTotalBytes: 16 * GB,
	memFreeBytes: 8 * GB,
	sessionCount: 2,
	topProcesses: [],
}

export const PRESSURE_OK: HostPressure = { ...base, load1: 1.234, memDaemonTreeBytes: 3 * GB }

export const PRESSURE_WARN: HostPressure = {
	...base,
	cpuPct: 75,
	cpuLevel: 'warn',
	memPct: 72,
	memLevel: 'warn',
	memUsedBytes: 11.5 * GB,
	memFreeBytes: 4.5 * GB,
	sessionCount: 1,
}

export const PRESSURE_CRIT: HostPressure = {
	...base,
	cpuPct: 95,
	cpuLevel: 'crit',
	memPct: 91,
	memLevel: 'crit',
	memUsedBytes: 14.6 * GB,
	memFreeBytes: 1.4 * GB,
	sessionCount: 0,
	load1: 8,
	memDaemonTreeBytes: 6 * GB,
}

export const PROCESS_GROUPS: readonly HostProcessGroup[] = [
	{ name: 'node', processCount: 4, cpuPct: 41.5, memBytes: 3.2 * GB, startedByDaemon: true },
	{ name: 'Google Chrome Helper', processCount: 12, cpuPct: 18, memBytes: 2.1 * GB, startedByDaemon: false },
	{ name: 'claude', processCount: 1, cpuPct: 7.25, memBytes: 900 * 1024 * 1024, startedByDaemon: true },
	{ name: 'rust-analyzer', processCount: 1, cpuPct: 92, memBytes: 1.4 * GB, startedByDaemon: false },
	{ name: 'launchd', processCount: 1, cpuPct: 0.3, memBytes: 12 * 1024 * 1024, startedByDaemon: false },
]

export const MEM_TOTAL_BYTES = 16 * GB
