import {
	ArtifactUploader,
	FileStorageError,
	type SharedFolderInstructions,
	type TaskFile,
	type UploadOperation,
	type UploadResult,
} from '@humanlayer/session-sdk-artifacts'

import { createArtifactsCollection } from '@/collections/electric/artifacts'
import { createFolderArtifactsCollection, createSharedFoldersCollection } from '@/collections/electric/shared-folders'
import type { TasksCollection } from '@/collections/electric/tasks'
import type { ArtifactCollectionLike, ArtifactData } from '@/collections/types'
import type { DaemonRuntime } from '@/effects/runtime'
import { Sentry } from '@/instrument'
import logger from '@/logger'
import type { ORPCClient } from '@/orpc/client'

import { validateArtifactWritePath } from './artifact-path-validation'
import { getArtifactRecordPath, getArtifactStoragePath, setupArtifactPaths } from './artifact-paths'
import { isReservedArtifactTrashSubpath } from './artifact-trash'
import {
	classifyUploadError,
	type DaemonArtifactHostOptions,
	daemonArtifactHost,
	uploadFailureReason,
} from './daemon-artifact-host'
import { type CompleteCollection, followSharedFolders, type SharedFolderRow } from './follow-shared-folders'
import { sharedFolderSource } from './shared-folder-notes'
import type {
	FolderChangesResult,
	ISyncManager,
	ISyncService,
	ITaskSyncContext,
	SyncServiceDebugState,
} from './sync-service-types'
import type { FolderComparison } from './task-folder/compare-folder'
import { ArtifactDownloadError, type DownloadTiming } from './task-folder/download'
import { NOTHING_IN_SHARED_FOLDERS, type SharedFolder, type SharedFolderReport } from './task-folder/shared-folders'
import { type ScanContext, TaskFolder, type TaskFolderPaths, type TrashedFile } from './task-folder/task-folder'
import { createUploadFailureNotices } from './upload-failure-notices'

export type { ISyncManager, ISyncService, ITaskSyncContext, SyncServiceDebugState } from './sync-service-types'

/**
 * Interface for individual session-scoped sync managers.
 * Exported so hooks and tests can reference the type.
 */
/**
 * Interface for the sync service that manages task-scoped sync contexts.
 * Exported so tests can provide mock implementations.
 */
/** A task's artifacts collection, and the subscription that keeps the task folder up to date with it. */
interface TaskArtifactState {
	collection: ArtifactCollectionLike
	unsubscribe: { unsubscribe: () => void }
	cleanup?: () => Promise<void>
}

export interface SyncServiceOptions {
	readonly daemonRuntime?: DaemonRuntime
	createArtifactsCollection?: (
		syncOrigin: string,
		token: string,
		taskId: string,
	) => {
		collection: ArtifactCollectionLike
		cleanup?: () => Promise<void>
	}
	/** The folders that other tasks share with this one, and the files in such a folder. */
	openSharedFolders?: (taskId: string) => CompleteCollection<SharedFolderRow>
	openSharedFiles?: (sourceTaskId: string, sourcePath: string) => CompleteCollection<ArtifactData>
	setupArtifactPaths?: (
		cwd: string,
		taskId: string,
		taskSlug: string,
	) => Promise<{ storagePath: string; symlinkPath: string }>
	/** Where the task's files and their record live. Tests point this away from the real home folder. */
	taskFolderPaths?: (taskId: string) => TaskFolderPaths
	readyTimeoutMs?: number
	/** Tests shorten the waits between tries. */
	uploadBackoff?: DaemonArtifactHostOptions['backoff']
	downloadTiming?: DownloadTiming
	serverCan?: DaemonArtifactHostOptions['serverCan']
}

/**
 * Resolve task slug from the first artifact that has a non-null task_slug.
 */
function resolveTaskSlug(artifacts: ReadonlyArray<ArtifactData>): string | null {
	for (const artifact of artifacts) {
		if (artifact.task_slug) return artifact.task_slug
	}
	return null
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T | null> {
	let timeout: ReturnType<typeof setTimeout> | undefined
	const timeoutPromise = new Promise<null>((resolve) => {
		timeout = setTimeout(() => resolve(null), timeoutMs)
	})

	try {
		return await Promise.race([promise, timeoutPromise])
	} finally {
		if (timeout) clearTimeout(timeout)
	}
}

/** How long a daemon that stops waits for rows being written. It is killed after 5 seconds in all. */
const SHUTDOWN_WAIT_MS = 2_000

/** How long a new session waits for files that are on their way. */
const MISSING_FILES_WAIT_MS = 5_000

/** Asking the API for a signed URL takes a moment, so a longer wait means a lost connection. */
const URL_TIMEOUT_MS = 30_000

/** The agent and the files' rows wait for this call. If it fails, the next scan makes it again. */
const APPLY_CHANGES_TIMEOUT_MS = 30_000

/** Production implementation of ISyncManager. The task folder remembers what the cloud has. */
export class SyncManager implements ISyncManager {
	private readonly uploader: ArtifactUploader
	readonly notices = createUploadFailureNotices()

	constructor(private readonly options: DaemonArtifactHostOptions) {
		this.uploader = new ArtifactUploader(daemonArtifactHost(options))
	}

	async send(file: TaskFile, operation?: UploadOperation): Promise<UploadResult> {
		// The hooks and scans leave these out. This is the last check before anything reaches the cloud,
		// so it waits for the shared folders from before a restart.
		await this.options.folder.shared.whenLoaded()
		if (this.isInSharedFolder(file.name)) {
			return { status: 'refused', reason: 'it is in a folder that another task shares with this one' }
		}
		const result = await this.uploader.send(file, operation)
		if (result.status === 'saved' || result.status === 'unchanged') this.notices.forget(file.name)
		return result
	}

	async findSaved(fileName: string, filePath: string): Promise<{ artifactId: string; hash: string } | undefined> {
		return this.options.folder.findSaved(fileName, filePath, () =>
			this.options.collection?.toArray.find((artifact) => artifact.file_name === fileName),
		)
	}

	commandStarted(id: string): void {
		this.options.folder.commandStarted(this.options.sessionId, id)
	}

	commandEnded(id: string): boolean {
		return this.options.folder.commandEnded(this.options.sessionId, id)
	}

	allCommandsEnded(): void {
		this.options.folder.allCommandsEnded(this.options.sessionId)
	}

	scan<Result>(run: () => Promise<Result>): Promise<Result> {
		return this.options.folder.scan(run)
	}

	isInSharedFolder(fileName: string): boolean {
		return this.options.folder.shared.contains(fileName)
	}

	sharedFolderOf(fileName: string): SharedFolder | undefined {
		return this.options.folder.shared.folderOf(fileName)
	}

	async restoreSharedFolders(listNames?: ScanContext['listNames']): Promise<SharedFolderReport> {
		const { folder, taskId, sessionId } = this.options
		try {
			return await folder.restoreSharedFolders(listNames)
		} catch (error) {
			logger.error({ err: error, taskId, sessionId }, 'Task folder: could not restore its shared folders')
			Sentry.captureException(error, { tags: { error_type: 'shared_folder_restore', task_id: taskId } })
			return NOTHING_IN_SHARED_FOLDERS
		}
	}

	async compareFolder(...[listNames, named = []]: Parameters<ISyncManager['compareFolder']>) {
		const { folder, taskId, sessionId } = this.options
		folder.nameMoves(named)
		try {
			const comparison = await folder.compare(this.scanContext(listNames))
			// Until the server says, what vanished stays in the record, and applyFolderChanges waits.
			if (!comparison || this.canChangeCloud !== false) return comparison
			await folder.forgetVanished(comparison)
		} catch (error) {
			logger.warn({ err: error, taskId, sessionId }, 'Task folder: could not compare it, so only uploading')
		}
		return undefined
	}

	async applyFolderChanges(
		found: FolderComparison,
		{ listNames, failedUploads, signal }: Parameters<ISyncManager['applyFolderChanges']>[1],
	): Promise<FolderChangesResult> {
		const { folder, orpc, taskId, sessionId } = this.options
		// A moved file waits too, or it would become a new artifact beside the one that should move.
		if (this.canChangeCloud === undefined)
			return { moved: [], deleted: [], postponed: found.diff.moves.map((move) => move.to) }
		try {
			const applied = await folder.applyChanges(found, {
				...this.scanContext(listNames),
				failedUploads,
				signal,
				lookAgain: () =>
					folder.scan(async () => {
						const later = await this.compareFolder(listNames)
						// A new file can be the one that vanished, edited. Only a command's scan uploads it, so that goes first.
						if (!later || later.diff.uploads.length > 0) return
						await this.applyFolderChanges(later, { listNames, failedUploads })
					}),
				send: ({ moves, deletes }) =>
					orpc.artifacts.applyChanges(
						{ taskId, sessionId, moves: [...moves], deletes: [...deletes] },
						{ signal: AbortSignal.timeout(APPLY_CHANGES_TIMEOUT_MS) },
					),
			})
			if (applied.moved.length + applied.deleted.length > 0)
				logger.info({ taskId, sessionId, ...applied }, 'Task folder: moved and deleted artifacts')
			return applied
		} catch (error) {
			const willRetry = classifyUploadError(error).kind !== 'skip'
			logger.warn({ err: error, taskId, sessionId, willRetry }, 'Task folder: could not change the cloud')
			if (!willRetry) await folder.forgetVanished(found)
			const postponed = willRetry ? found.diff.moves.map((move) => move.to) : []
			return { moved: [], deleted: [], postponed, failure: { reason: uploadFailureReason(error), willRetry } }
		}
	}

	/**
	 * Without the rows, this host can't tell whether the cloud has something newer. Undefined until the
	 * server's first heartbeat reply says whether it can move and delete artifacts.
	 */
	private get canChangeCloud(): boolean | undefined {
		const { collection, serverCan } = this.options
		if (collection === undefined || serverCan === undefined) return false
		return serverCan('moveArtifacts')
	}

	private scanContext(listNames: ScanContext['listNames']): ScanContext {
		return { listNames, listRows: () => this.options.collection?.toArray ?? [] }
	}

	getCollection(): ArtifactCollectionLike | undefined {
		return this.options.collection
	}

	takeTrashed(): readonly TrashedFile[] {
		return this.options.folder.takeTrashed()
	}
}

/**
 * Production implementation of ITaskSyncContext.
 * Owns a task's Electric collection and folder,
 * and creates session-scoped SyncManagers.
 */
export class TaskSyncContext implements ITaskSyncContext {
	constructor(
		private readonly orpc: ORPCClient,
		private readonly taskId: string,
		private readonly collection: ArtifactCollectionLike | undefined,
		private readonly folder: TaskFolder,
		private readonly tasksCollection: TasksCollection,
		private readonly uploadOptions: Pick<DaemonArtifactHostOptions, 'backoff' | 'serverCan'> = {},
	) {}

	createSessionManager(sessionId: string): ISyncManager {
		logger.debug({ sessionId, taskId: this.taskId }, 'Creating SyncManager for session')
		return new SyncManager({
			orpc: this.orpc,
			taskId: this.taskId,
			sessionId,
			collection: this.collection,
			folder: this.folder,
			...this.uploadOptions,
		})
	}

	findMissingFiles(): Promise<string[]> {
		this.folder.retryMissing()
		return this.folder.missing(MISSING_FILES_WAIT_MS)
	}

	getSharedFolders(): SharedFolderInstructions[] {
		return this.folder.shared
			.list()
			.map(({ folder, isEmpty }) => ({ name: folder.name, source: sharedFolderSource(folder), isEmpty }))
	}

	getCollection(): ArtifactCollectionLike | undefined {
		return this.collection
	}

	canMoveArtifacts(): boolean {
		return this.collection !== undefined && this.uploadOptions.serverCan?.('moveArtifacts') === true
	}

	getTaskSlug(): string | null {
		return this.tasksCollection.toArray.find((t) => t.id === this.taskId)?.slug ?? null
	}
}

/**
 * Production implementation of ISyncService.
 * Manages task-scoped sync contexts (Electric collections + disk writers).
 * Session-scoped managers are created via TaskSyncContext.createSessionManager().
 */
export class SyncService implements ISyncService {
	private readonly syncOrigin: string
	private readonly token: string
	private readonly orpc: ORPCClient
	private readonly createArtifactsCollectionImpl: NonNullable<SyncServiceOptions['createArtifactsCollection']>
	private readonly openSharedFolders: NonNullable<SyncServiceOptions['openSharedFolders']>
	private readonly openSharedFiles: NonNullable<SyncServiceOptions['openSharedFiles']>
	private readonly setupArtifactPaths: NonNullable<SyncServiceOptions['setupArtifactPaths']>
	private readonly taskFolderPaths: NonNullable<SyncServiceOptions['taskFolderPaths']>
	private readonly readyTimeoutMs: number
	private readonly uploadOptions: Pick<DaemonArtifactHostOptions, 'backoff' | 'serverCan'>
	private readonly downloadTiming: SyncServiceOptions['downloadTiming']

	/** Task-scoped contexts: collection + disk writer + factory for session managers */
	private taskRegistry = new Map<string, TaskArtifactState>()
	/** Guards against concurrent ensureTaskSync calls for the same taskId */
	private pendingTaskSetup = new Map<string, Promise<TaskSyncContext>>()
	/** Keeps references to TaskSyncContexts for shutdown */
	private taskContexts = new Map<string, TaskSyncContext>()
	/** Tasks whose setup failed. Their context uploads, but receives nothing. */
	private failedTaskIds = new Set<string>()
	/** One for each task, so a context without a collection still remembers what it uploaded. */
	private taskFolders = new Map<string, TaskFolder>()

	/** For each task, its shared folders and how long the first session waits for them. */
	private readonly followedFolders = new Map<string, { stop: () => Promise<void>; firstLook: Promise<unknown> }>()

	private readonly tasksCollection: TasksCollection

	constructor(
		orpc: ORPCClient,
		syncOrigin: string,
		token: string,
		tasksCollection: TasksCollection,
		options: SyncServiceOptions = {},
	) {
		this.orpc = orpc
		this.syncOrigin = syncOrigin
		this.token = token
		this.tasksCollection = tasksCollection
		this.createArtifactsCollectionImpl = options.createArtifactsCollection ?? createArtifactsCollection
		this.openSharedFolders =
			options.openSharedFolders ?? ((taskId) => createSharedFoldersCollection(syncOrigin, token, taskId))
		this.openSharedFiles =
			options.openSharedFiles ??
			((taskId, path) => createFolderArtifactsCollection(syncOrigin, token, taskId, path))
		this.setupArtifactPaths =
			options.setupArtifactPaths ??
			((cwd, taskId, taskSlug) => {
				if (options.daemonRuntime === undefined) {
					return Promise.reject(new Error('SyncService requires daemonRuntime for artifact path setup'))
				}
				return setupArtifactPaths(cwd, taskId, taskSlug, options.daemonRuntime)
			})
		this.taskFolderPaths =
			options.taskFolderPaths ??
			((taskId) => ({ storagePath: getArtifactStoragePath(taskId), recordPath: getArtifactRecordPath(taskId) }))
		this.readyTimeoutMs = options.readyTimeoutMs ?? 10_000
		this.uploadOptions = { backoff: options.uploadBackoff, serverCan: options.serverCan }
		this.downloadTiming = options.downloadTiming
	}

	/**
	 * Ensure a task-scoped sync context exists.
	 * Get-or-create semantics for the task collection + disk writer.
	 * Returns a TaskSyncContext from which session managers can be created.
	 *
	 * Steps:
	 * 1. Get or create task's artifacts collection + disk writer subscription
	 * 2. Wait for initial sync readiness (10s timeout)
	 * 3. Return TaskSyncContext for creating session managers
	 */
	async ensureTaskSync(
		taskId: string,
		cwd: string,
		{ isNewSession = false }: { isNewSession?: boolean } = {},
	): Promise<ITaskSyncContext> {
		// Check if context already exists
		const existing = this.taskContexts.get(taskId)
		if (existing && !(isNewSession && this.failedTaskIds.has(taskId))) {
			await this.followFoldersOf(taskId)
			return existing
		}

		// Concurrent setup in progress — wait for it
		const pending = this.pendingTaskSetup.get(taskId)
		if (pending) return pending

		// Create new
		const setupPromise = this.createTaskContext(taskId, cwd)
		this.pendingTaskSetup.set(taskId, setupPromise)

		try {
			const [context] = await Promise.all([setupPromise, this.followFoldersOf(taskId)])
			this.taskContexts.set(taskId, context)
			this.failedTaskIds.delete(taskId)
			return context
		} catch (error) {
			const errMsg = error instanceof Error ? (error.stack ?? error.message) : String(error)
			logger.error({ taskId, errMsg }, 'Failed to create task sync context')
			Sentry.captureException(error, {
				tags: { task_id: taskId },
			})
			// Return a context without a collection: uploads still work. The next session tries the setup again.
			const degraded = this.createContext(taskId, undefined)
			this.taskContexts.set(taskId, degraded)
			this.failedTaskIds.add(taskId)
			return degraded
		} finally {
			this.pendingTaskSetup.delete(taskId)
		}
	}

	/**
	 * Shutdown all task collections and disk writer subscriptions.
	 * Called during daemon graceful shutdown.
	 */
	async shutdown(): Promise<void> {
		for (const [taskId, state] of this.taskRegistry) {
			try {
				state.unsubscribe.unsubscribe()
				logger.debug({ taskId }, 'Unsubscribed task disk writer')
			} catch (error) {
				logger.error({ err: error, taskId }, 'Error unsubscribing task disk writer')
				Sentry.captureException(error, {
					tags: { error_type: 'sync_service_unsubscribe', task_id: taskId },
				})
			}
			try {
				await state.cleanup?.()
				logger.debug({ taskId }, 'Cleaned up task artifacts collection')
			} catch (error) {
				logger.error({ err: error, taskId }, 'Error cleaning up task artifacts collection')
				Sentry.captureException(error, {
					tags: { error_type: 'sync_service_collection_cleanup', task_id: taskId },
				})
			}
		}
		for (const [taskId, { stop }] of this.followedFolders) {
			await stop().catch((error: unknown) => {
				logger.error({ err: error, taskId }, 'Error stopping the sync of shared folders')
				Sentry.captureException(error, {
					tags: { error_type: 'sync_service_shared_folders', task_id: taskId },
				})
			})
		}
		this.followedFolders.clear()
		await Promise.all([...this.taskFolders.values()].map((folder) => folder.flush(SHUTDOWN_WAIT_MS)))
		this.taskFolders.clear()
		this.taskRegistry.clear()
		this.taskContexts.clear()
		this.failedTaskIds.clear()
		this.pendingTaskSetup.clear()
		logger.info('SyncService shutdown complete')
	}

	getDebugState(): SyncServiceDebugState {
		return {
			activeTaskIds: [...this.taskContexts.keys()].sort(),
			registeredTaskIds: [...this.taskRegistry.keys()].sort(),
			pendingTaskIds: [...this.pendingTaskSetup.keys()].sort(),
		}
	}

	private folderFor(taskId: string): TaskFolder {
		let folder = this.taskFolders.get(taskId)
		if (!folder) {
			folder = new TaskFolder(
				this.taskFolderPaths(taskId),
				async (artifact) => {
					const signal = AbortSignal.timeout(URL_TIMEOUT_MS)
					return (await this.orpc.artifacts.downloadUrl({ artifactId: artifact.id }, { signal })).downloadUrl
				},
				this.downloadTiming,
			)
			this.taskFolders.set(taskId, folder)
		}
		return folder
	}

	/**
	 * Starts to follow the folders that are shared with a task, and waits for their files the first time.
	 * Never rejects, because a task works without them. A server that can't share folders is asked again
	 * with the next session.
	 */
	private async followFoldersOf(taskId: string): Promise<void> {
		if (!this.uploadOptions.serverCan?.('sharedFolders')) return
		let followed = this.followedFolders.get(taskId)
		if (!followed) {
			try {
				const { ready, stop } = followSharedFolders({
					taskId,
					folder: this.folderFor(taskId),
					openFolders: () => this.openSharedFolders(taskId),
					openFiles: this.openSharedFiles,
					nameOfTask: (id) => this.tasksCollection.toArray.find((task) => task.id === id)?.name ?? undefined,
				})
				followed = { stop, firstLook: withTimeout(ready, this.readyTimeoutMs) }
				this.followedFolders.set(taskId, followed)
			} catch (error) {
				logger.error({ err: error, taskId }, 'Could not follow the shared folders of a task')
				Sentry.captureException(error, { tags: { error_type: 'shared_folder_sync', task_id: taskId } })
				return
			}
		}
		await followed.firstLook
	}

	private createContext(taskId: string, collection: ArtifactCollectionLike | undefined): TaskSyncContext {
		return new TaskSyncContext(
			this.orpc,
			taskId,
			collection,
			this.folderFor(taskId),
			this.tasksCollection,
			this.uploadOptions,
		)
	}

	/**
	 * Create a task-scoped sync context: collection readiness and the subscription that updates the folder.
	 */
	private async createTaskContext(taskId: string, cwd: string): Promise<TaskSyncContext> {
		logger.debug({ taskId }, 'Creating artifacts collection for task')

		const folder = this.folderFor(taskId)
		const { collection, cleanup } = this.createArtifactsCollectionImpl(this.syncOrigin, this.token, taskId)
		let unsubscribe: { unsubscribe: () => void } | undefined

		// The folder link. Rows wait for it, because linking can move files into the task folder.
		let link: Promise<unknown> | undefined
		const ensureLink = (taskSlug: string) =>
			(link ??= this.setupArtifactPaths(cwd, taskId, taskSlug).catch((error: unknown) => {
				link = undefined // the next row tries again
				throw error
			}))

		try {
			// Subscribe before waiting so the task folder receives both initial state and later changes.
			unsubscribe = this.keepFolderUpToDate(collection, folder, taskId, ensureLink)
			const artifacts = await withTimeout(collection.toArrayWhenReady(), this.readyTimeoutMs)

			if (artifacts === null) {
				logger.warn(
					{ taskId, readyTimeoutMs: this.readyTimeoutMs },
					'Artifact sync timed out, proceeding without initial artifacts',
				)
				Sentry.captureMessage('Artifact sync timeout', {
					level: 'warning',
					tags: { task_id: taskId },
				})
			} else if (artifacts.length === 0) {
				logger.warn({ taskId }, 'Task sync ready with zero artifacts')
			}

			logger.debug(
				{ taskId, ready: artifacts !== null, artifactCount: artifacts?.length ?? 0 },
				'Artifact sync readiness resolved',
			)

			// Resolve task slug: prefer tasks collection (available at boot), fall back to artifacts
			const taskRecord = this.tasksCollection.toArray.find((t) => t.id === taskId)
			let taskSlug = taskRecord?.slug ?? null
			if (!taskSlug && artifacts) {
				taskSlug = resolveTaskSlug(artifacts)
			}
			if (!taskSlug) {
				logger.warn(
					{ taskId, artifactCount: artifacts?.length ?? 0, taskRecordFound: !!taskRecord },
					'Could not resolve task slug from tasks collection or artifacts',
				)
			}

			// Set up artifact symlink structure eagerly when taskSlug is available
			// This ensures symlinks are ready even for tasks with no initial artifacts
			if (taskSlug) {
				await ensureLink(taskSlug)
			}

			const state: TaskArtifactState = { collection, unsubscribe, cleanup }
			this.taskRegistry.set(taskId, state)
			logger.debug(
				{ taskId, taskSlug, initialArtifactCount: artifacts?.length ?? 0 },
				'Task artifacts collection ready',
			)

			return this.createContext(taskId, collection)
		} catch (error) {
			unsubscribe?.unsubscribe()
			await cleanup?.()
			throw error
		}
	}

	/** Passes every row to the task folder: first the current ones, then each change. */
	private keepFolderUpToDate(
		collection: ArtifactCollectionLike,
		folder: TaskFolder,
		taskId: string,
		ensureLink: (taskSlug: string) => Promise<unknown>,
	): { unsubscribe: () => void } {
		const { storagePath } = this.taskFolderPaths(taskId)

		return collection.subscribeChanges(
			(changes) => {
				logger.debug(
					{
						taskId,
						changeCount: changes.length,
						types: changes.map((c) => c.type),
						fileNames: changes.map((c) => c.value?.file_name),
						storageTypes: changes.map((c) => c.value?.storage_type),
					},
					'Received changes from artifacts collection',
				)
				for (const change of changes) {
					const artifact = change.value
					if (isReservedArtifactTrashSubpath(artifact.file_name)) {
						logger.debug(
							{ taskId, fileName: artifact.file_name, changeType: change.type },
							'Skipping disk management for reserved artifact trash path',
						)
						continue
					}
					const validation = validateArtifactWritePath(artifact.file_name, storagePath)
					if (!validation.valid) {
						logger.warn(
							{ taskId, fileName: artifact.file_name, reason: validation.reason },
							'Rejected artifact write in sync: path traversal detected',
						)
						continue
					}
					const taskSlug =
						this.tasksCollection.toArray.find((t) => t.id === taskId)?.slug ?? artifact.task_slug
					if (!taskSlug) {
						logger.debug({ taskId, fileName: artifact.file_name }, 'Skipping disk write: no task slug')
						continue
					}

					// Deleted rows arrive as updates, as inserts after a reconnect, and as removals from the shape.
					const isDeleted = change.type === 'delete' || artifact.is_deleted
					ensureLink(taskSlug)
						.then(() => (isDeleted ? folder.applyDelete(artifact) : folder.applyRow(artifact)))
						.catch((error: unknown) => this.reportFailedChange(taskId, artifact, error))
				}
			},
			{ includeInitialState: true },
		)
	}

	private reportFailedChange(taskId: string, artifact: ArtifactData, error: unknown): void {
		const details = {
			taskId,
			artifactId: artifact.id,
			fileName: artifact.file_name,
			storageType: artifact.storage_type,
			s3Key: artifact.s3_key,
		}
		if (error instanceof ArtifactDownloadError) {
			const { cause } = error
			const answer = cause instanceof FileStorageError ? { status: cause.status, code: cause.code } : {}
			logger.error({ ...details, ...answer, err: cause }, 'Task folder: failed to download artifact from S3')
			Sentry.captureException(error, { tags: { task_id: taskId }, extra: { ...details, ...answer } })
			return
		}
		logger.error({ ...details, err: error }, 'Task folder: failed to apply an artifact change')
		Sentry.captureException(error, { tags: { task_id: taskId }, extra: details })
	}
}
