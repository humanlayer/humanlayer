import { describe, expect, it } from 'vitest'

import { compareHosts, recentSourceDirectories } from './data.ui'

describe('compareHosts', () => {
	const view = (name: string, online: boolean, lastSeen: number, local = false) => ({
		host: { host_id: name },
		name,
		online,
		lastSeen,
		local,
	})
	it('keeps online hosts in name order whichever sent the latest heartbeat, so the default host holds still', () => {
		const before = [view('beta', true, 2), view('alpha', true, 1), view('old', false, 5)].sort(compareHosts)
		const after = [view('beta', true, 3), view('alpha', true, 4), view('old', false, 5)].sort(compareHosts)
		expect(before.map((host) => host.name)).toEqual(['alpha', 'beta', 'old'])
		expect(after.map((host) => host.name)).toEqual(['alpha', 'beta', 'old'])
	})
	it('lists offline hosts after online ones, most recently seen first', () => {
		const sorted = [view('a', false, 1), view('b', false, 9), view('c', true, 0)].sort(compareHosts)
		expect(sorted.map((host) => host.name)).toEqual(['c', 'b', 'a'])
	})
	it("puts this computer's host first among online hosts, and among offline ones", () => {
		const sorted = [
			view('alpha', true, 1),
			view('zulu', true, 1, true),
			view('seen', false, 9),
			view('mine', false, 2, true),
		].sort(compareHosts)
		expect(sorted.map((host) => host.name)).toEqual(['zulu', 'alpha', 'mine', 'seen'])
	})
})

describe('recentSourceDirectories', () => {
	it('lists a directory task in worktrees as the directory it started from', () => {
		const worktree = '~/.humanlayer/workspaces/fix-login-0001/app'
		const tasks = [
			{ default_working_directory: worktree, workspace_spec: { directory: '/code/app' } },
			{ default_working_directory: '/code/other', workspace_spec: null },
		] as never
		expect(
			recentSourceDirectories([worktree, '/code/other', '/code/app', '~/.humanlayer/workspaces/x/y'], tasks),
		).toEqual(['/code/app', '/code/other'])
	})
})
