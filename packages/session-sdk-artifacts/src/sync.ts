// Task files. `<cwd>/.humanlayer/tasks/<slug>` links to the task's folder in the riptide home, and
// files under it go to the cloud through ArtifactUploader. There is no watcher: the host reports
// written paths and asks for scans (after a shell command, at bind, at the end), and each scan
// compares the folder with the ledger the host keeps. Nothing is ever deleted.

import { appendFile, lstat, mkdir, readdir, readFile, readlink, realpath, symlink, unlink } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

import {
	type Backoff,
	type Channel,
	type DaemonPath,
	type DaemonRequest,
	type DaemonResponse,
	errorMessage,
	sleepUnref,
} from '@humanlayer/session-sdk-base'
import { git } from '@humanlayer/session-sdk-sessions'

import { artifactInstructions } from './instructions.ts'
import { isInSharedFolder, isSyncableSubpath, parseSharedFolders, SHARED_FOLDERS_FILE } from './rules.ts'
import { ArtifactUploader, fileVersion, type UploaderHost } from './uploader.ts'

/** hash: what the cloud stores for the file. mtimeSize: its `fileVersion` when it was read. */
export interface LedgerEntry {
	hash: string
	mtimeSize: string
}

/** What the file sync needs from the agent integration around it. */
export interface ArtifactHost {
	readonly channel: Channel
	readonly taskId: string
	readonly sessionId: string
	readonly cwd: string
	/** The task's folder in the riptide home, which `<cwd>/.humanlayer/tasks/<slug>` links to. */
	readonly store: string
	/** Aborts calls in flight when the session ends. */
	readonly signal: AbortSignal
	readonly backoff?: Backoff
	/** Files sent so far, by subpath. The sync changes it in place; save() persists it. */
	ledger(): Record<string, LedgerEntry>
	/** Persists the ledger soon. */
	save(): void
	/** The file just synced, for a status line. */
	note(file: string): void
	/** A notice shown once per key. */
	warn(key: string, message: string): void
	readonly log: (line: string) => void
	daemonCall<P extends DaemonPath>(
		channel: Channel,
		path: P,
		body: DaemonRequest<P>,
		signal?: AbortSignal,
	): Promise<DaemonResponse<P>>
	/** Called before the sync makes a folder link, so later sessions can tell its links from a worktree's own. */
	recordLink?(path: string, taskId: string): Promise<void>
}

/** The system prompt section, named after HumanLayer's own block. */
export const HINT_SECTION = 'artifacts_directory_information'

/** The slug as one safe path segment. An attach by uuid has none: no folder and no hint. */
export function safeSlug(slug: string | undefined): string | undefined {
	return slug && /^[a-z0-9][\w.-]*$/i.test(slug) ? slug : undefined
}

export function taskFolder(cwd: string, slug: string): string {
	return join(cwd, '.humanlayer', 'tasks', slug)
}

/** The prompt hint for a bound or pending session: the shared instructions, and its web app link once it has one. */
export function artifactsHint(cwd: string, taskSlug: string | undefined, sessionUrl?: string): string | undefined {
	const parts: string[] = []
	const slug = safeSlug(taskSlug)
	if (slug) parts.push(artifactInstructions(taskFolder(cwd, slug)))
	if (sessionUrl)
		parts.push(
			`The user can follow this session in HumanLayer at ${sessionUrl}\nIf they ask to see or open the session, open that URL (for example with \`open\` on macOS or \`xdg-open\` on Linux).`,
		)
	return parts.length > 0 ? parts.join('\n\n') : undefined
}

/**
 * Links `folder` to `store` as the daemon does, then keeps git from seeing it. A link to another
 * task, or a broken one, is replaced; a link to this task's folder in another riptide home stays.
 * A real dir already there (the model wrote first) stays and syncs as it is.
 * Returns the folder's realpath, or undefined when a file sits at the path.
 */
async function openFolder(host: ArtifactHost, folder: string): Promise<string | undefined> {
	const { store, cwd, log } = host
	await mkdir(store, { recursive: true })
	await mkdir(dirname(folder), { recursive: true })
	const st = await lstat(folder).catch(() => undefined)
	if (st?.isSymbolicLink()) {
		if (basename(await realpath(folder).catch(() => '')) !== basename(store)) {
			log(`relinking ${folder} to ${store}`)
			// A broken link to this same task (the daemon's, say) stays someone else's link.
			const mine = basename(await readlink(folder)) !== basename(store)
			await unlink(folder)
			await linkFolder(host, folder, mine)
		}
	} else if (!st) {
		await linkFolder(host, folder, true)
	} else if (!st.isDirectory()) {
		log(`${folder} is not a folder; task files will not sync`)
		return undefined
	}
	await excludeFromGit(cwd).catch((err) => log(`info/exclude: ${errorMessage(err)}`))
	return realpath(folder)
}

/** mine: the link is this integration's, so it goes in the record first (a crash then leaves no unrecorded link). */
async function linkFolder(host: ArtifactHost, folder: string, mine: boolean): Promise<void> {
	if (mine) await host.recordLink?.(folder, basename(host.store))
	try {
		await symlink(host.store, folder, 'dir')
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
	}
}

/** Adds `.humanlayer/tasks/` to the repo's info/exclude unless git ignores it already. Never touches .gitignore. */
async function excludeFromGit(cwd: string): Promise<void> {
	if ((await git(cwd, 'check-ignore', '-q', '--no-index', '--', '.humanlayer/tasks')) !== undefined) return
	const [prefix, path] = await Promise.all([
		git(cwd, 'rev-parse', '--show-prefix'),
		git(cwd, 'rev-parse', '--git-path', 'info/exclude'),
	])
	if (prefix === undefined || !path) return // not a git repo
	const file = resolve(cwd, path)
	await mkdir(dirname(file), { recursive: true })
	const text = await readFile(file, 'utf8').catch(() => '')
	const line = `/${prefix.replace(/[*?[\\]/g, '\\$&')}.humanlayer/tasks/`
	if (text.split(/\r?\n/).includes(line)) return
	await appendFile(file, `${text && !text.endsWith('\n') ? '\n' : ''}${line}\n`)
}

/** The path as a subpath of one of the roots, by its logical path, then by its realpath. */
async function subpathOf(path: string, roots: string[]): Promise<string | undefined> {
	const under = (p: string) => {
		for (const root of roots) {
			const rel = relative(root, p)
			if (rel && !rel.startsWith('..') && !isAbsolute(rel)) return rel.split(sep).join('/')
		}
		return undefined
	}
	const real = await realpath(path).catch(() => undefined)
	return under(resolve(path)) ?? (real ? under(real) : undefined)
}

/** The folders other tasks share with this one, which the daemon lists in the folder. They are its, so nothing in them is sent. */
async function readSharedFolders(folder: string): Promise<ReadonlySet<string>> {
	return parseSharedFolders(await readFile(join(folder, SHARED_FOLDERS_FILE), 'utf8').catch(() => ''))
}

/** Regular files under the folder, as subpaths. Links inside it are not followed, as in the daemon's scan. */
async function listFolder(folder: string): Promise<string[]> {
	const [names, shared] = await Promise.all([listFiles(folder), readSharedFolders(folder)])
	return names.filter((name) => isSyncableSubpath(name) && !isInSharedFolder(name, shared))
}

/**
 * One folder at a time, not with readdir's `recursive`: under Bun that follows a linked folder, so it
 * would list files from outside the task folder, and a link loop would make it throw. A folder that
 * can't be read is left out, but the task folder itself rejects.
 */
async function listFiles(folder: string, prefix = ''): Promise<string[]> {
	const entries = await readdir(prefix ? join(folder, prefix) : folder, { withFileTypes: true }).catch(
		(error: unknown) => {
			if (!prefix) throw error
			return []
		},
	)
	const names: string[] = []
	for (const entry of entries) {
		const name = `${prefix}${entry.name}`
		if (entry.isFile()) names.push(name)
		else if (entry.isDirectory()) names.push(...(await listFiles(folder, `${name}/`)))
	}
	return names
}

/** The file lane: its own queue beside the event outbox, one file at a time. */
export class ArtifactSync {
	private readonly host: ArtifactHost
	private readonly folder: string
	private readonly uploader: ArtifactUploader
	/** Resolves to the roots a touched path may sit under, or undefined if there is no folder. */
	private readonly ready: Promise<string[] | undefined>
	/** Files in the uploader's queue. Another touch adds nothing, because the uploader reads the file when its turn comes. */
	private readonly queued = new Set<string>()

	/** Links the task folder and scans it. `folder` is taskFolder(cwd, slug). */
	constructor(host: ArtifactHost, folder: string) {
		this.host = host
		this.folder = folder
		this.uploader = new ArtifactUploader(uploadsWithLedger(host))
		this.ready = openFolder(host, folder).then(
			(real) => (real ? [folder, real] : undefined),
			(err) => {
				host.log(`task folder ${folder}: ${errorMessage(err)}`)
				return undefined
			},
		)
		this.touched({}) // the scan at bind
	}

	touched(t: { path?: string }): void {
		if (this.uploader.isStopped) return
		const run = t.path ? this.syncPath(t.path) : this.scan()
		run.catch((err) => this.host.log(`task files: ${errorMessage(err)}`))
	}

	/** The scan, then the queue, within ms in all. Never rejects. */
	async flush(ms: number): Promise<void> {
		const end = Date.now() + ms
		const run = this.scan().then(() => this.uploader.drain(Math.max(0, end - Date.now())))
		await Promise.race([run.catch(() => undefined), sleepUnref(ms)])
	}

	close(): void {
		this.uploader.close()
	}

	private async syncPath(path: string): Promise<void> {
		const roots = await this.ready
		const name = roots && (await subpathOf(path, roots))
		if (!name) return
		if (!isSyncableSubpath(name)) {
			this.host.log(`task file ${name} skipped: .trash, the list of shared folders, or a name the server refuses`)
			return
		}
		if (isInSharedFolder(name, await readSharedFolders(this.folder))) {
			this.host.log(`task file ${name} skipped: it is in a folder shared from another task`)
			return
		}
		// Links aren't followed, as in a scan: not the file, and not a folder on the way to it.
		const file = this.pathOf(name)
		if (!(await lstat(file).catch(() => undefined))?.isFile()) return
		const real = await realpath(file).catch(() => undefined)
		const inside = real && relative(roots[1] ?? this.folder, real) // roots[1]: the folder's realpath
		if (!inside || inside.startsWith('..') || isAbsolute(inside)) {
			this.host.log(`task file ${name} skipped: it is reached through a link`)
			return
		}
		this.push(name)
	}

	/** Queues each file whose version the ledger doesn't have. Never rejects. */
	private async scan(): Promise<void> {
		if (!(await this.ready) || this.uploader.isStopped) return
		const names = await listFolder(this.folder).catch((err) => {
			this.host.log(`task folder scan: ${errorMessage(err)}`)
			return []
		})
		const stats = await Promise.all(names.map((name) => lstat(this.pathOf(name)).catch(() => undefined)))
		const ledger = this.host.ledger()
		names.forEach((name, i) => {
			const st = stats[i]
			const now = st && fileVersion(st)
			if (now && ledger[name]?.mtimeSize !== now && !this.uploader.isRefused(name, now)) this.push(name)
		})
	}

	private push(name: string): void {
		if (this.uploader.isStopped || this.queued.has(name)) return
		this.queued.add(name)
		void this.uploader.send({ name, path: this.pathOf(name) }).then((result) => {
			this.queued.delete(name)
			if ('isStale' in result && result.isStale) this.push(name)
		})
	}

	private pathOf(name: string): string {
		return join(this.folder, ...name.split('/'))
	}
}

/** Uploads through the host's daemon calls, with its ledger as the memory of what the cloud has. */
function uploadsWithLedger(host: ArtifactHost): UploaderHost {
	const remember = (name: string, entry: LedgerEntry) => {
		host.ledger()[name] = entry
		host.save()
	}
	return {
		taskId: host.taskId,
		sessionId: host.sessionId,
		signal: host.signal,
		backoff: host.backoff,
		log: host.log,
		upsert: (body) => host.daemonCall(host.channel, 'artifacts/upsert', body, host.signal),
		createUpload: (body) => host.daemonCall(host.channel, 'artifacts/createUpload', body, host.signal),
		operationFor: ({ name, path }) => ({
			type: host.ledger()[name] ? 'Edit' : 'Write',
			contents: { path, file_path: path },
		}),
		findSaved: async ({ name }, version) => {
			const hash = await version.hash()
			if (host.ledger()[name]?.hash !== hash) return undefined
			remember(name, { hash, mtimeSize: version.mtimeSize })
			return {}
		},
		save: async ({ name }, version, upload) => {
			const saved = await upload(async () => undefined)
			host.note(name)
			remember(name, { ...version })
			return saved
		},
		// A 403 here means no edit rights on the task: stop this lane, not the mirror.
		onStop: (reason) => host.warn(`artifacts:${reason}`, `HumanLayer: task files stopped syncing: ${reason}`),
	}
}
