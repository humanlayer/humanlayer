import { createArtifactsCollection } from '@/collections/electric/artifacts'
import type { TasksCollection } from '@/collections/electric/tasks'
import type { ArtifactCollectionLike, ArtifactData } from '@/collections/types'
import type { DaemonRuntime } from '@/effects/runtime'
import { Sentry } from '@/instrument'
import logger from '@/logger'
import type { ORPCClient } from '@/orpc/client'

import { ArtifactS3DownloadError } from '../agents/claudecode/errors'
import { validateArtifactWritePath } from './artifact-path-validation'
import { getArtifactRecordPath, getArtifactStoragePath, setupArtifactPaths } from './artifact-paths'
import { isReservedArtifactTrashSubpath } from './artifact-trash'
import type { ISyncManager, ISyncService, ITaskSyncContext, SyncServiceDebugState } from './sync-service-types'
import { hashText } from './task-folder/files'
import { TaskFolder, type TaskFolderPaths } from './task-folder/task-folder'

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
	setupArtifactPaths?: (
		cwd: string,
		taskId: string,
		taskSlug: string,
	) => Promise<{ storagePath: string; symlinkPath: string }>
	/** Where the task's files and their record live. Tests point this away from the real home folder. */
	taskFolderPaths?: (taskId: string) => TaskFolderPaths
	readyTimeoutMs?: number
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

/** Long enough for 100 KB/s, so a stalled upload can't hold its file forever. */
const uploadTimeoutMs = (bytes: number) => 30_000 + Math.ceil(bytes / 100)

/**
 * Production implementation of ISyncManager.
 * Uploads call the daemon API directly, through the task folder, which remembers what the cloud has.
 * A failed upload rejects and leaves the file alone.
 */
export class SyncManager implements ISyncManager {
	constructor(
		private readonly orpc: ORPCClient,
		private readonly taskId: string,
		private readonly sessionId: string,
		private readonly collection: ArtifactCollectionLike | undefined,
		private readonly folder: TaskFolder,
	) {}

	async upsertArtifact(input: {
		fileName: string
		content: string
		operationType: 'Write' | 'Edit' | 'MultiEdit' | 'Read'
		operationContents: Record<string, unknown>
		frontmatter?: Record<string, unknown>
	}): Promise<{ artifactId: string; designQuestionsResolved?: boolean }> {
		logger.debug({ taskId: this.taskId, sessionId: this.sessionId, fileName: input.fileName }, 'Upserting artifact')
		return this.folder.save(input.fileName, hashText(input.content), async () => {
			const result = await this.orpc.artifacts.upsert({
				taskId: this.taskId,
				sessionId: this.sessionId,
				fileName: input.fileName,
				content: input.content,
				operationType: input.operationType,
				operationContents: input.operationContents,
				frontmatter: input.frontmatter,
			})
			return { artifactId: result.artifactId, designQuestionsResolved: result.designQuestionsResolved }
		})
	}

	async uploadS3Artifact(params: {
		fileName: string
		contentType: string
		contentHash: string
		fileSizeBytes: number
		bytes: ArrayBuffer
	}): Promise<{ artifactId: string }> {
		const { fileName, contentType, contentHash, fileSizeBytes, bytes } = params
		return this.folder.save(fileName, contentHash, async (rowSaved) => {
			const { artifactId, uploadUrl } = await this.orpc.artifacts.createUpload({
				taskId: this.taskId,
				fileName,
				contentType,
				contentHash,
				fileSizeBytes,
			})
			await rowSaved(artifactId)

			const response = await fetch(uploadUrl, {
				method: 'PUT',
				body: bytes,
				headers: { 'Content-Type': contentType },
				signal: AbortSignal.timeout(uploadTimeoutMs(fileSizeBytes)),
			})
			if (!response.ok) throw new Error(`File storage refused the upload: HTTP ${response.status}`)
			return { artifactId }
		})
	}

	async findSaved(fileName: string, filePath: string): Promise<{ artifactId: string; hash: string } | undefined> {
		return this.folder.findSaved(fileName, filePath, () =>
			this.collection?.toArray.find((artifact) => artifact.file_name === fileName),
		)
	}

	getCollection(): ArtifactCollectionLike | undefined {
		return this.collection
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
	) {}

	createSessionManager(sessionId: string): ISyncManager {
		logger.debug({ sessionId, taskId: this.taskId }, 'Creating SyncManager for session')
		return new SyncManager(this.orpc, this.taskId, sessionId, this.collection, this.folder)
	}

	getCollection(): ArtifactCollectionLike | undefined {
		return this.collection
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
	private readonly setupArtifactPaths: NonNullable<SyncServiceOptions['setupArtifactPaths']>
	private readonly taskFolderPaths: NonNullable<SyncServiceOptions['taskFolderPaths']>
	private readonly readyTimeoutMs: number

	/** Task-scoped contexts: collection + disk writer + factory for session managers */
	private taskRegistry = new Map<string, TaskArtifactState>()
	/** Guards against concurrent ensureTaskSync calls for the same taskId */
	private pendingTaskSetup = new Map<string, Promise<TaskSyncContext>>()
	/** Keeps references to TaskSyncContexts for shutdown */
	private taskContexts = new Map<string, TaskSyncContext>()
	/** One for each task, so a context without a collection still remembers what it uploaded. */
	private taskFolders = new Map<string, TaskFolder>()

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
	async ensureTaskSync(taskId: string, cwd: string): Promise<ITaskSyncContext> {
		// Check if context already exists
		const existing = this.taskContexts.get(taskId)
		if (existing) return existing

		// Concurrent setup in progress — wait for it
		const pending = this.pendingTaskSetup.get(taskId)
		if (pending) return pending

		// Create new
		const setupPromise = this.createTaskContext(taskId, cwd)
		this.pendingTaskSetup.set(taskId, setupPromise)

		try {
			const context = await setupPromise
			this.taskContexts.set(taskId, context)
			return context
		} catch (error) {
			const errMsg = error instanceof Error ? (error.stack ?? error.message) : String(error)
			logger.error({ taskId, errMsg }, 'Failed to create task sync context')
			Sentry.captureException(error, {
				tags: { task_id: taskId },
			})
			// Return a context without a collection — upsert still works via oRPC
			const degraded = new TaskSyncContext(
				this.orpc,
				taskId,
				undefined,
				this.folderFor(taskId),
				this.tasksCollection,
			)
			this.taskContexts.set(taskId, degraded)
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
		await Promise.all([...this.taskFolders.values()].map((folder) => folder.flush()))
		this.taskFolders.clear()
		this.taskRegistry.clear()
		this.taskContexts.clear()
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
			folder = new TaskFolder(this.taskFolderPaths(taskId), (artifact) => this.download(taskId, artifact))
			this.taskFolders.set(taskId, folder)
		}
		return folder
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

			return new TaskSyncContext(this.orpc, taskId, collection, folder, this.tasksCollection)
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

	private async download(taskId: string, artifact: ArtifactData): Promise<Uint8Array> {
		logger.debug({ taskId, fileName: artifact.file_name, artifactId: artifact.id }, 'Downloading artifact from S3')
		const { downloadUrl } = await this.orpc.artifacts.downloadUrl({ artifactId: artifact.id })
		const response = await fetch(downloadUrl)
		if (!response.ok) {
			throw new ArtifactS3DownloadError(artifact.id, artifact.s3_key ?? '', response.status, response.statusText)
		}
		return new Uint8Array(await response.arrayBuffer())
	}

	private reportFailedChange(taskId: string, artifact: ArtifactData, error: unknown): void {
		const details = {
			taskId,
			artifactId: artifact.id,
			fileName: artifact.file_name,
			storageType: artifact.storage_type,
			s3Key: artifact.s3_key,
		}
		if (error instanceof ArtifactS3DownloadError) {
			const { status, statusText } = error
			logger.error({ ...details, status, statusText }, 'Task folder: failed to download artifact from S3')
			Sentry.captureException(error, { tags: { task_id: taskId }, extra: { ...details, status } })
			return
		}
		logger.error({ ...details, err: error }, 'Task folder: failed to apply an artifact change')
		Sentry.captureException(error, { tags: { task_id: taskId }, extra: details })
	}
}
