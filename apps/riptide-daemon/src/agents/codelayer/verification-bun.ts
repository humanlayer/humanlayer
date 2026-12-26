import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat, readFile, readdir, readlink, realpath, rename, rm } from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const gitEnv = {
	PATH: '/usr/bin:/bin',
	GIT_CONFIG_NOSYSTEM: '1',
	GIT_CONFIG_GLOBAL: '/dev/null',
	GIT_OPTIONAL_LOCKS: '0',
}
const MAX_ENTRIES = 300_000
const TRUSTED_ORIGIN = /^https:\/\/github\.com\/agonza1\/humanlayer(?:\.git)?$/

async function git(cwd: string, ...args: string[]) {
	return (
		await exec('/usr/bin/git', ['-c', 'core.fsmonitor=false', ...args], {
			cwd,
			env: gitEnv,
			timeout: 5000,
			maxBuffer: 4 * 1024 * 1024,
		})
	).stdout
}

async function inspect(path: string) {
	try {
		return await lstat(path, { bigint: true })
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
		return undefined
	}
}

const inside = (path: string, root: string) => path === root || path.startsWith(root + sep)

/** Only inspect generated dependency trees. Include metadata for every object and never follow links. */
async function snapshot(paths: string[], root: string, originals = paths) {
	const digest = createHash('sha256')
	const device = (await lstat(root, { bigint: true })).dev
	let entries = 0
	async function visit(path: string, original: string, name: string, isRoot: boolean) {
		if (++entries > MAX_ENTRIES) throw new Error('Dependency tree exceeds inspection limit')
		if (name === '.git' || name === '.sentinel-lease.json') throw new Error('Protected dependency contents')
		const st = await lstat(path, { bigint: true })
		if (st.dev !== device || Number(st.uid) !== process.getuid?.()) throw new Error('Dependency ownership changed')
		// A same-volume rename changes the root ctime.
		digest.update(
			JSON.stringify([
				name,
				String(st.dev),
				String(st.ino),
				String(st.mode),
				String(st.size),
				String(st.mtimeNs),
				String(isRoot ? st.birthtimeNs : st.ctimeNs),
			]),
		)
		if (st.isSymbolicLink() && !isRoot) {
			const target = await readlink(path)
			if (isAbsolute(target) || !inside(resolve(dirname(original), target), root))
				throw new Error('Unverified dependency link')
			digest.update(JSON.stringify(target))
		} else if (st.isDirectory()) {
			for (const entry of (await readdir(path)).sort())
				await visit(join(path, entry), join(original, entry), entry, false)
		} else if (!st.isFile() || isRoot || st.nlink !== 1n) {
			throw new Error('Unverified dependency file')
		}
	}
	for (const [index, path] of paths.entries()) {
		const original = originals[index]
		if (!original) throw new Error('Missing original dependency path')
		if ((await realpath(path)) !== path) throw new Error('Dependency root is aliased')
		await visit(path, original, '', true)
	}
	return digest.digest('hex')
}

async function ensureIdle(paths: string[]) {
	const { stdout, stderr } = await exec('/usr/sbin/lsof', ['-nP', '-u', String(process.getuid?.()), '-Fn0'], {
		timeout: 20_000,
		maxBuffer: 32 * 1024 * 1024,
	})
	// The sandbox cannot stat certain unrelated mounts. lsof supplies their
	// device IDs even there. Accept only recognized warnings for other
	// devices, since none of our paths may cross a mount.
	const devices = new Set(
		(await Promise.all(paths.map(async (path) => (await inspect(path))?.dev))).filter((dev) => dev !== undefined),
	)
	let messages = stderr
	while (messages) {
		const warning =
			/^lsof: WARNING: can't stat\(\) \S+ file system (\/[^\n]+)\n +Output information may be incomplete\.\n +assuming "dev=([0-9a-f]+)" from mount table\n/.exec(
				messages,
			)
		const mount = warning?.[1]
		const device = warning?.[2]
		if (
			!warning ||
			!mount ||
			!device ||
			paths.some((path) => inside(path, mount)) ||
			devices.has(BigInt('0x' + device))
		)
			throw new Error('Could not inspect dependency handles')
		messages = messages.slice(warning[0].length)
	}
	if (!stdout.includes('\0n/')) throw new Error('Could not inspect dependency handles')
	for (const record of stdout.split('\0')) {
		const path = record.trimStart().slice(1)
		if (record.trimStart().startsWith('n') && paths.some((root) => inside(path, root)))
			throw new Error('Dependencies are open')
	}
}

/** Limit the installer to trusted, tracked inputs in the configured local HumanLayer clone. */
export async function prepareBunVerification(
	root: string,
	cwd: string,
	expectedRoot: string,
	scratch: string,
	signal: AbortSignal,
	clean: boolean,
) {
	const bun = process.env.HUMANLAYER_VERIFICATION_BUN
	const cache = process.env.BUN_INSTALL_CACHE_DIR
	if (
		process.platform !== 'darwin' ||
		!bun ||
		!cache ||
		!isAbsolute(bun) ||
		!isAbsolute(cache) ||
		!isAbsolute(expectedRoot) ||
		(await realpath(bun)) !== bun ||
		(await realpath(cache)) !== cache
	)
		throw new Error('Managed Bun verification is unavailable on this host')
	const user = process.getuid?.()
	const scratchIdentity = await inspect(scratch)
	if (
		user === undefined ||
		!inside(cwd, root) ||
		(await realpath(root)) !== root ||
		(await lstat(root)).uid !== user ||
		!(await lstat(cache)).isDirectory() ||
		(await lstat(cache)).uid !== user ||
		(await lstat(cache)).dev !== (await lstat(root)).dev ||
		!scratchIdentity?.isDirectory() ||
		scratchIdentity.uid !== BigInt(user) ||
		(await realpath(scratch)) !== scratch ||
		scratchIdentity.dev !== BigInt((await lstat(root)).dev)
	)
		throw new Error('Incompatible Bun verification paths')
	const common = (await git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir')).trim()
	const specific = (await git(root, 'rev-parse', '--absolute-git-dir')).trim()
	if (
		(await realpath(expectedRoot)) !== expectedRoot ||
		common !== expectedRoot ||
		specific === common ||
		!TRUSTED_ORIGIN.test((await git(root, 'remote', 'get-url', 'origin')).trim())
	)
		throw new Error('Managed Bun verification requires a linked HumanLayer worktree')
	const modules = join(root, 'node_modules')
	const installedModules = await inspect(modules)
	if (
		installedModules?.isDirectory() &&
		(await realpath(modules)) === modules &&
		installedModules.uid === BigInt(user)
	)
		return undefined
	if (installedModules || !clean) throw new Error('Fresh Bun installation requires a clean, empty checkout')
	// The root manifests, per-workspace manifests and package patches must match
	// the host's trusted main. Normal verification still handles changed inputs.
	const specs = [
		'package.json',
		'bun.lock',
		'bunfig.toml',
		'.npmrc',
		':(glob)**/package.json',
		':(glob)**/bunfig.toml',
		':(glob)**/.npmrc',
		':(glob)**/*.patch',
	]
	if (await git(root, 'diff', '--no-ext-diff', '--name-only', 'refs/remotes/origin/main', '--', ...specs))
		throw new Error('Bun inputs differ from trusted main')

	const files = (await git(root, 'ls-files', '-z', '--', ...specs)).split('\0').filter(Boolean)
	if (!['package.json', 'bun.lock', 'bunfig.toml', '.npmrc'].every((name) => files.includes(name)))
		throw new Error('Trusted Bun configuration is incomplete')
	// Match the repository's explicit workspace globs. Package manifests outside
	// these paths can be inputs but cannot grant permission to clean a directory.
	const workspaces = new Set([''])
	for (const file of files) {
		const current = join(root, file)
		if ((await realpath(current)) !== current || !(await lstat(current)).isFile())
			throw new Error('Bun input is aliased')
		const trusted = (
			await exec('/usr/bin/git', ['show', 'refs/remotes/origin/main:' + file], {
				cwd: root,
				env: gitEnv,
				encoding: 'buffer',
				timeout: 5000,
				maxBuffer: 4 * 1024 * 1024,
			})
		).stdout
		if (!trusted.equals(await readFile(current))) throw new Error('Bun input does not match trusted main')
		if (/^(apps|contracts|packages|vendor)\/[^/]+\/package\.json$/.test(file)) workspaces.add(dirname(file))
	}
	for (const group of ['apps', 'contracts', 'packages', 'vendor']) {
		const directory = join(root, group)
		if (!(await inspect(directory))) continue
		if ((await realpath(directory)) !== directory) throw new Error('Workspace root is aliased')
		for (const entry of await readdir(directory, { withFileTypes: true })) {
			if (entry.isSymbolicLink()) throw new Error('Workspace path is aliased')
			const base = join(group, entry.name)
			if (entry.isDirectory() && !workspaces.has(base) && (await inspect(join(root, base, 'package.json'))))
				throw new Error('Untracked Bun workspace')
		}
	}
	const paths = Array.from(workspaces, (base) => join(root, base, 'node_modules'))
	for (const base of workspaces) {
		for (const name of ['.npmrc', 'bunfig.toml']) {
			const file = join(base, name)
			if (!files.includes(file) && (await inspect(join(root, file))))
				throw new Error('Untracked Bun configuration')
		}
	}

	// Partial installations are left for the caller to diagnose.
	const existing = await Promise.all(paths.map(inspect))
	if (existing.some(Boolean)) throw new Error('A dependency path is already occupied')
	for (const path of paths)
		if (!(await git(root, 'check-ignore', '--', path))) throw new Error('Dependency path is not Git-ignored')

	await ensureIdle([root])
	signal.throwIfAborted()
	let ownershipStart = 0n
	async function checkLeases() {
		for (const base of workspaces) {
			if (await inspect(join(root, base, '.sentinel-lease.json')))
				throw new Error('A workspace lease protects dependencies')
		}
	}
	return {
		async beforeInstall() {
			await checkLeases()
			for (const path of paths) {
				if (await inspect(path)) throw new Error('Dependencies appeared before installation')
			}
			signal.throwIfAborted()
			ownershipStart = BigInt(Date.now()) * 1_000_000n
		},
		command: [
			bun,
			'install',
			'--frozen-lockfile',
			'--backend=clonefile',
			'--no-progress',
			'--ignore-scripts',
			'--cache-dir',
			cache,
		] as const,
		async finishedInstall() {
			signal.throwIfAborted()
			const created: string[] = []
			if (!ownershipStart) throw new Error('Fresh installation ownership was not verified')
			await checkLeases()
			for (const path of paths) {
				const info = await inspect(path)
				if (!info) continue
				if (!info.isDirectory() || info.birthtimeNs < ownershipStart)
					throw new Error('Dependency creation was not verified')
				created.push(path)
			}
			if (!created.includes(modules)) throw new Error('No isolated Bun installation')
			const installed = await snapshot(created, root)
			return async () => {
				await checkLeases()
				await ensureIdle(created)
				if ((await snapshot(created, root)) !== installed) throw new Error('Verification changed dependencies')
				const current = await inspect(scratch)
				if (
					!current?.isDirectory() ||
					current.ino !== scratchIdentity.ino ||
					current.dev !== scratchIdentity.dev ||
					current.birthtimeNs !== scratchIdentity.birthtimeNs ||
					(await realpath(scratch)) !== scratch
				)
					throw new Error('Verification scratch changed')
				// Move verified owned trees into private scratch, keeping their
				// original names for validation of relative workspace links.
				const retired: Array<{ original: string; destination: string; inode: bigint }> = []
				try {
					for (const [index, original] of created.entries()) {
						const destination = join(scratch, 'finished-bun-dependencies-' + index)
						const identity = await inspect(original)
						if (!identity?.isDirectory() || (await inspect(destination)))
							throw new Error('Dependency retirement path changed')
						await rename(original, destination)
						retired.push({ original, destination, inode: identity.ino })
					}
					const destinations = retired.map(({ destination }) => destination)
					await ensureIdle([...created, ...destinations])
					if ((await snapshot(destinations, root, created)) !== installed)
						throw new Error('Dependency retirement identity changed')
					signal.throwIfAborted()
				} catch (error) {
					for (const { original, destination, inode } of retired.reverse()) {
						// A conflicting writer keeps its checkout path. Leave
						// the isolated copy in scratch if we cannot restore it.
						try {
							if (!(await inspect(original)) && (await inspect(destination))?.ino === inode)
								await rename(destination, original)
						} catch {
							// Preserve anything that cannot be reattached safely.
						}
					}
					throw error
				}
				for (const { destination } of retired) await rm(destination, { recursive: true })
			}
		},
	}
}
