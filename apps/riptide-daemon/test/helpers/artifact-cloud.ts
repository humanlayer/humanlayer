import { execFile } from 'node:child_process'
import { access, mkdir, readdir, readFile, symlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'

import { isInSharedFolder } from '@humanlayer/riptide-api-contract/lib/filename-validation'
import { SHARED_FOLDERS_FILE } from '@humanlayer/session-sdk-artifacts'

import type { ArtifactChangeMessage, ArtifactData } from '@/collections/types'
import { type ShellSyncResult, syncShellCreatedArtifacts } from '@/lib/artifact-sync-utils'
import { handleSharedFile } from '@/lib/shared-folder-notes'
import { SyncManager } from '@/lib/sync-service'
import { hashText } from '@/lib/task-folder/files'
import { TaskFolder } from '@/lib/task-folder/task-folder'
import type { ORPCClient } from '@/orpc/client'

const run = promisify(execFile)

const TASK_SLUG = 'two-hosts'

type ApplyChangesInput = Parameters<ORPCClient['artifacts']['applyChanges']>[0]

interface Row extends ArtifactData {
	former_names: string[] | null
}

/** A folder that a task gets from another one. */
interface Share {
	readonly name: string
	readonly source: ArtifactCloud
	readonly path: string
}

/**
 * The server side of a task that several hosts share. It keeps only text, and follows the same rules
 * as `saveArtifact` and `applyFolderChanges` in riptide-api, whose own tests check them.
 */
export class ArtifactCloud {
	readonly taskId = crypto.randomUUID()
	readonly rows = new Map<string, Row>()
	readonly applied: ApplyChangesInput[] = []
	/** Makes the upload of a file fail. */
	refuseUpload: (fileName: string) => Error | undefined = () => undefined
	/** Makes the call that moves and deletes fail. */
	refuseChanges: Error | undefined
	/** Runs when a host's moves and deletes arrive, before they count. */
	beforeChanges: () => Promise<void> = async () => {}
	/** Hosts give up on their moves and deletes, and `applyLate` makes the server do them after all. */
	isHanging = false
	private readonly late: ApplyChangesInput[] = []
	shares: Share[] = []
	/** Tasks that get a folder from this one. */
	private readonly sharedWith = new Set<ArtifactCloud>()
	private readonly hosts: Host[] = []
	/** Every content each artifact had, now or in an earlier version. */
	private readonly contentOf = new Map<string, Set<string>>()
	private nextId = 1

	addHost(directory: string, options: { canMoveArtifacts?: boolean } = {}): Promise<Host> {
		const host = new Host(this, directory, options.canMoveArtifacts ?? true)
		this.hosts.push(host)
		return host.start().then(() => host)
	}

	/**
	 * Saves a file, as another host or the web app does. A host's old copy of an artifact that moved away
	 * from this path isn't saved, unless the host says it knows that this artifact moved.
	 */
	save(fileName: string, content: string, knownMovedAway: readonly string[] = []): Row {
		const current = this.at(fileName)
		const contentHash = hashText(content)
		const moved = [...this.rows.values()].find(
			(row) =>
				row.former_names?.includes(fileName) &&
				!knownMovedAway.includes(row.id) &&
				this.contentOf.get(row.id)?.has(contentHash),
		)
		if (!current && moved) return moved
		return this.commit({
			id: current?.id ?? `artifact-${this.nextId++}`,
			file_name: fileName,
			former_names: current?.former_names ?? null,
			content,
			content_hash: contentHash,
			task_slug: TASK_SLUG,
			storage_type: 'postgres',
			s3_key: null,
			is_deleted: false,
		})
	}

	move(from: string, to: string): void {
		const { id: artifactId } = this.at(from) ?? { id: '' }
		this.change({ taskId: this.taskId, moves: [{ artifactId, from, to }], deletes: [] })
	}

	delete(path: string): void {
		const { id: artifactId, content_hash: contentHash } = this.at(path) ?? { id: '', content_hash: '' }
		this.change({ taskId: this.taskId, moves: [], deletes: [{ artifactId, path, contentHash }] })
	}

	applyLate(): void {
		for (const input of this.late.splice(0)) this.change(input)
	}

	restore(path: string): void {
		const row = this.at(path)
		if (row) this.commit({ ...row, is_deleted: false })
	}

	/** Shares a folder of another task with this one. */
	async share(name: string, source: ArtifactCloud, path: string): Promise<void> {
		this.shares.push({ name, source, path })
		source.sharedWith.add(this)
		await this.settleShares()
	}

	async unshare(name: string): Promise<void> {
		this.shares = this.shares.filter((share) => share.name !== name)
		await this.settleShares()
	}

	private async settleShares(): Promise<void> {
		for (const host of this.hosts) host.deliverShares()
		for (const host of this.hosts) await host.settle()
	}

	/** The files that aren't deleted: `{ 'plan.md': 'artifact-1: what it says' }`. */
	get files(): Record<string, string> {
		const live = [...this.rows.values()].filter((row) => !row.is_deleted)
		return Object.fromEntries(live.map((row) => [row.file_name, `${row.id}: ${row.content}`]).sort())
	}

	readonly orpc = {
		artifacts: {
			upsert: async ({
				fileName,
				content,
				knownMovedAway,
			}: {
				fileName: string
				content: string
				knownMovedAway?: string[]
			}) => {
				const refusal = this.refuseUpload(fileName)
				if (refusal) throw refusal
				if (this.isShared(fileName))
					throw Object.assign(new Error('Could not save into a shared folder'), { status: 400 })
				const { id: artifactId, file_name: savedAt } = this.save(fileName, content, knownMovedAway)
				return { artifactId, transactionId: '1', created: true, isStaleCopy: savedAt !== fileName }
			},
			applyChanges: async (input: ApplyChangesInput) => {
				this.applied.push(input)
				await this.beforeChanges()
				if (this.refuseChanges) throw this.refuseChanges
				if (this.isHanging) {
					this.late.push(input)
					throw new DOMException('The operation timed out.', 'TimeoutError')
				}
				return { ...this.change(input), transactionId: '1' }
			},
		},
	} as unknown as ORPCClient

	private isShared(path: string): boolean {
		return this.shares.some((share) => isInSharedFolder(path, share.name))
	}

	private at(fileName: string): Row | undefined {
		return [...this.rows.values()].find((row) => row.file_name === fileName)
	}

	private change({ moves, deletes }: ApplyChangesInput) {
		const isAt = (artifactId: string, paths: readonly string[]) => {
			const row = this.rows.get(artifactId)
			return row !== undefined && paths.includes(row.file_name) && !row.is_deleted
		}
		const changed: Row[] = []
		const update = (artifactId: string, change: Partial<Row>) => {
			const row = this.rows.get(artifactId)
			if (!row) return
			this.rows.set(artifactId, { ...row, ...change })
			this.remember({ ...row, ...change })
			changed.push({ ...row, ...change })
		}
		const valid = moves.filter(
			(move) => isAt(move.artifactId, [move.from, ...(move.maybeAt ?? [])]) && !this.isShared(move.to),
		)
		const moving = new Set(valid.map((move) => move.artifactId))
		const holders = new Map(valid.map((move) => [move.to, this.at(move.to)]))
		const deleted = deletes
			.filter(
				({ artifactId, path, contentHash, maybeAt = [] }) =>
					isAt(artifactId, [path, ...maybeAt]) && this.rows.get(artifactId)?.content_hash === contentHash,
			)
			.map(({ artifactId, path }) => ({ artifactId, path }))
		for (const { artifactId } of deleted) update(artifactId, { is_deleted: true })
		const moved = valid.map(({ artifactId, to }) => {
			const from = this.rows.get(artifactId)?.file_name ?? ''
			if (from === to) return { artifactId, path: to }
			const holder = holders.get(to)
			const { content = '', content_hash = '', former_names } = this.rows.get(artifactId) ?? {}
			if (holder && !holder.is_deleted && !moving.has(holder.id)) {
				update(holder.id, { content, content_hash })
				update(artifactId, { is_deleted: true })
				return { artifactId: holder.id, path: to }
			}
			if (holder?.is_deleted) update(holder.id, { file_name: `${to} (2)` })
			const earlier = (former_names ?? []).filter((name) => name !== from && name !== to)
			update(artifactId, { file_name: to, former_names: [...earlier, from] })
			return { artifactId, path: to }
		})
		for (const row of changed) this.deliver(row)
		return { moved, deleted }
	}

	private commit(row: Row): Row {
		this.rows.set(row.id, row)
		this.remember(row)
		this.deliver(row)
		return row
	}

	private remember({ id, content_hash }: Row): void {
		this.contentOf.set(id, (this.contentOf.get(id) ?? new Set()).add(content_hash))
	}

	private deliver(row: Row): void {
		for (const host of this.hosts) host.deliver(row)
		for (const task of this.sharedWith) for (const host of task.hosts) host.deliverShares()
	}
}

/** One host with an agent: the real sync manager and task folder, and a folder that real commands change. */
export class Host {
	/** Rows arrive at once, unless this is set. Then they wait for `catchUp`. */
	isOffline = false
	/** Whether this host's user can open the tasks that folders are shared from. */
	canOpenSources = true
	private folder: TaskFolder
	private manager: SyncManager
	private readonly received = new Map<string, Row>()
	private waiting: Row[] = []
	private applying: Promise<unknown>[] = []

	constructor(
		private readonly cloud: ArtifactCloud,
		private readonly directory: string,
		/** What the server's heartbeat says, for every capability. Undefined: it hasn't said yet. */
		public canMoveArtifacts: boolean | undefined,
	) {
		;[this.folder, this.manager] = this.open()
	}

	/** Where the task's files are. */
	get path(): string {
		return join(this.directory, 'artifacts', 'task')
	}

	get recordPath(): string {
		return join(this.directory, 'artifact-records', 'task.json')
	}

	private get worktree(): string {
		return join(this.directory, 'worktree')
	}

	/** Where the agent sees the task's files. */
	private get link(): string {
		return join(this.worktree, '.humanlayer', 'tasks', TASK_SLUG)
	}

	async start(): Promise<void> {
		const { link } = this
		await mkdir(this.path, { recursive: true })
		await mkdir(dirname(link), { recursive: true })
		await symlink(this.path, link)
		for (const row of this.cloud.rows.values()) this.deliver(row)
		this.deliverShares()
		await this.settle()
	}

	/** The record and the folder are all that a daemon has left after a restart. The rows arrive again. */
	async restart(): Promise<void> {
		await this.folder.flush()
		;[this.folder, this.manager] = this.open()
		for (const row of this.cloud.rows.values()) this.deliver(row)
		this.deliverShares()
		await this.settle()
	}

	private open(): [TaskFolder, SyncManager] {
		const folder = new TaskFolder({ storagePath: this.path, recordPath: this.recordPath }, () =>
			Promise.reject(new Error('these tests have no files in S3')),
		)
		return [folder, this.startSession(folder)]
	}

	private startSession(folder: TaskFolder): SyncManager {
		const rows = this.received
		return new SyncManager({
			orpc: this.cloud.orpc,
			taskId: this.cloud.taskId,
			sessionId: crypto.randomUUID(),
			folder,
			collection: {
				get toArray() {
					return [...rows.values()]
				},
				toArrayWhenReady: async () => [...rows.values()],
				subscribeChanges: (_: (changes: ArtifactChangeMessage[]) => void) => ({ unsubscribe: () => {} }),
			},
			backoff: { initialBackoffMs: 1, maxBackoffMs: 1 },
			serverCan: () => this.canMoveArtifacts,
		})
	}

	deliver(row: Row): void {
		if (this.isOffline) {
			this.waiting.push(row)
			return
		}
		this.received.set(row.id, row)
		if (row.file_name.startsWith('.trash/')) return
		this.applying.push(row.is_deleted ? this.folder.applyDelete(row) : this.folder.applyRow(row))
	}

	/** The proxy answers with every shared folder, and with every file in it that the host's user may read. */
	deliverShares(): void {
		if (this.isOffline) return
		const { shares } = this.cloud
		const folders = shares.map(({ name, source, path }) => ({
			name,
			sourceTaskId: source.taskId,
			sourceTaskName: 'Design system',
			sourcePath: path,
		}))
		this.applying.push(this.folder.setSharedFolders(folders))
		for (const { name, source } of shares) {
			const rows = this.canOpenSources ? [...source.rows.values()] : []
			this.applying.push(this.folder.shared.setFiles(name, rows))
		}
	}

	async catchUp(): Promise<void> {
		this.isOffline = false
		this.deliverShares()
		for (const row of this.waiting.splice(0)) this.deliver(row)
		await this.settle()
	}

	/** Waits for the rows that arrived, and for rows those led to. */
	async settle(): Promise<void> {
		while (this.applying.length > 0) await Promise.all(this.applying.splice(0))
		await this.folder.missing(1_000) // also waits for rows that the folder applies again by itself
		await this.folder.flush()
	}

	/** Runs a shell command in the task folder without the hook that follows an agent's command. */
	async shell(command: string): Promise<void> {
		await run('sh', ['-c', command], { cwd: this.path })
	}

	/** What the hook after an agent's Write or Edit tool says about a file in a shared folder. */
	writeHook(fileName: string): Promise<string | undefined> {
		return handleSharedFile(fileName, 'write', this.manager)
	}

	/** What the hook after an agent's command does. */
	async scan(
		options: {
			editedPaths?: string[]
			movedPaths?: { from: string; to: string }[]
			signal?: AbortSignal
			manager?: SyncManager
		} = {},
	): Promise<ShellSyncResult> {
		const result = await syncShellCreatedArtifacts({
			syncManager: options.manager ?? this.manager,
			sessionId: 'session',
			cwd: this.worktree,
			taskId: this.cloud.taskId,
			taskSlug: TASK_SLUG,
			signal: options.signal,
			editedPaths: options.editedPaths?.map((name) => join(this.link, name)),
			movedPaths: options.movedPaths?.map(({ from, to }) => ({
				from: join(this.link, from),
				to: join(this.link, to),
			})),
		})
		await this.settle()
		return result
	}

	/** An agent's shell command, with its hooks. */
	async agent(command: string, manager = this.manager): Promise<ShellSyncResult> {
		const id = crypto.randomUUID()
		manager.commandStarted(id)
		await this.shell(command)
		manager.commandEnded(id)
		return this.scan({ manager })
	}

	/** Another agent that works on the same task on this host. */
	addSession(): SyncManager {
		return this.startSession(this.folder)
	}

	exists(name: string): Promise<boolean> {
		return access(join(this.path, name)).then(
			() => true,
			() => false,
		)
	}

	/** Every file outside the trash, with its content. The daemon's list of shared folders isn't a task file. */
	async files(): Promise<Record<string, string>> {
		const entries = await readdir(this.path, { recursive: true, withFileTypes: true })
		const paths = entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name))
		const names = paths
			.map((path) => path.slice(this.path.length + 1))
			.filter((name) => !name.startsWith('.trash/') && name !== SHARED_FOLDERS_FILE)
		return Object.fromEntries(
			await Promise.all(names.sort().map(async (name) => [name, await readFile(join(this.path, name), 'utf8')])),
		)
	}
}
