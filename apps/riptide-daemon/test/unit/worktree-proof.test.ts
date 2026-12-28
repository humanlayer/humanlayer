import { execFileSync } from 'node:child_process'
import { mkdtemp, realpath, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test, vi } from 'vitest'

import { inspectWorktree } from '@/handlers/sessions/claim-session-run'

test('binds a home-relative session to its canonical Git worktree and rejects aliases', async () => {
	const home = await realpath(await mkdtemp(join(tmpdir(), 'admission-')))
	try {
		vi.stubEnv('HOME', home)
		const git = (...args: string[]) => execFileSync('git', args, { cwd: home, stdio: 'pipe' })
		git('init', '-b', 'main')
		git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--allow-empty', '-m', 'base')
		git('worktree', 'add', '-b', 'topic', 'checkout')
		const inspect = (working_directory: string) => inspectWorktree({ id: 'session', working_directory })
		const path = join(home, 'checkout')
		expect(await inspect('~/checkout')).toEqual({
			sessionId: 'session',
			homeDirectory: home,
			path,
			branch: 'topic',
		})
		expect(await inspect(path)).toMatchObject({ path, branch: 'topic' })
		await symlink(path, join(home, 'alias'))
		expect(await inspect('~/alias')).toBeUndefined()
		expect(await inspect('~/checkout/../checkout')).toBeUndefined()
		await symlink(home, join(path, 'node_modules'))
		expect(await inspect('~/checkout')).toBeUndefined()
	} finally {
		vi.unstubAllEnvs()
		await rm(home, { recursive: true, force: true })
	}
})
