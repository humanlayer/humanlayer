import { execFile } from 'node:child_process'
import { lstat, mkdir, mkdtemp, open, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { prepareBunVerification } from './verification-bun'

const exec = promisify(execFile)

describe.skipIf(process.platform !== 'darwin')('owned Bun dependency retirement', () => {
	let fixture: string
	let owner: string
	let task: string
	let modules: string
	let packageFile: string

	beforeEach(async () => {
		fixture = await realpath(await mkdtemp(join(tmpdir(), 'verification-bun-')))
		owner = join(fixture, 'owner')
		task = join(fixture, 'worktree')
		modules = join(task, 'node_modules')
		packageFile = join(modules, 'package.json')
		await mkdir(owner)
		await mkdir(join(fixture, 'cache'))
		await mkdir(join(fixture, 'scratch'))
		const git = (...args: string[]) => exec('/usr/bin/git', ['-C', owner, ...args])
		await git('init', '-q')
		await git('remote', 'add', 'origin', 'https://github.com/agonza1/humanlayer.git')
		await writeFile(join(owner, 'package.json'), '{"name":"humanlayer"}')
		await writeFile(join(owner, '.npmrc'), '')
		await writeFile(join(owner, 'bunfig.toml'), '[install]\nlinker = "isolated"\n')
		await writeFile(join(owner, '.gitignore'), 'node_modules\n')
		await writeFile(join(owner, 'bun.lock'), 'fixture')
		await git('add', '--all')
		await git('-c', 'user.name=Test', '-c', 'user.email=storage@example.test', 'commit', '-qm', 'fixture')
		await git('update-ref', 'refs/remotes/origin/main', 'HEAD')
		await git('worktree', 'add', '--quiet', '--detach', task, 'HEAD')
		vi.stubEnv('HUMANLAYER_VERIFICATION_BUN', await realpath(process.execPath))
		vi.stubEnv('BUN_INSTALL_CACHE_DIR', join(fixture, 'cache'))
	})
	afterEach(async () => {
		vi.unstubAllEnvs()
		if (fixture) await rm(fixture, { recursive: true, force: true })
	})

	function prepare() {
		const signal = new AbortController().signal
		return prepareBunVerification(task, task, join(owner, '.git'), join(fixture, 'scratch'), signal, true)
	}
	async function writeModules() {
		await mkdir(modules)
		await writeFile(packageFile, 'created for verification')
	}

	it('keeps preexisting dependencies outside the cleanup scope', async () => {
		await writeModules()
		expect(await prepare()).toBeUndefined()
		expect(await readFile(packageFile, 'utf8')).toBe('created for verification')
	})

	it('keeps created dependencies with open handles or modified contents', async () => {
		const setup = await prepare()
		if (!setup) throw new Error('Expected missing dependencies')
		await setup.beforeInstall()
		await writeModules()
		const retire = await setup.finishedInstall()
		const handle = await open(packageFile, 'r')
		try {
			await expect(retire()).rejects.toThrow('Dependencies are open')
		} finally {
			await handle.close()
		}
		await writeFile(packageFile, 'output changed')
		await expect(retire()).rejects.toThrow('Verification changed dependencies')
		expect(await readFile(packageFile, 'utf8')).toBe('output changed')
	}, 60_000)

	it('refuses a fresh directory that appeared before the installer starts', async () => {
		const setup = await prepare()
		if (!setup) throw new Error('Expected missing dependencies')
		await writeModules()
		await expect(setup.beforeInstall()).rejects.toThrow('Dependencies appeared')
		expect(await readFile(packageFile, 'utf8')).toBe('created for verification')
	})

	it('releases the verified tree after the command finishes', async () => {
		const setup = await prepare()
		if (!setup) throw new Error('Expected missing dependencies')
		expect(setup.command).toContain('--backend=clonefile')
		await setup.beforeInstall()
		await writeModules()
		await (
			await setup.finishedInstall()
		)()
		await expect(lstat(modules)).rejects.toMatchObject({ code: 'ENOENT' })
	}, 60_000)
})
