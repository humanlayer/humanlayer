// Connects ArtifactUploader to the daemon: its API client, and the task folder that remembers what
// the cloud has.

import type { ServerCapability } from '@humanlayer/riptide-api-contract/daemon/heartbeat'
import { FileStorageError, type SaveAfterUploadCalls, type UploaderHost } from '@humanlayer/session-sdk-artifacts'

import type { ArtifactCollectionLike } from '@/collections/types'
import logger from '@/logger'
import type { ORPCClient } from '@/orpc/client'
import { getHttpStatus, shouldRetryORPCRequest } from '@/orpc/retry-policy'

import { parseMatter } from './parse-matter'
import type { TaskFolder } from './task-folder/task-folder'

export interface DaemonArtifactHostOptions {
	readonly orpc: ORPCClient
	readonly taskId: string
	readonly sessionId: string
	readonly collection: ArtifactCollectionLike | undefined
	readonly folder: TaskFolder
	readonly backoff?: UploaderHost['backoff']
	/**
	 * What the server's heartbeat replies say it can do: undefined before the first reply. Without
	 * this, the server can do none of it.
	 */
	readonly serverCan?: (capability: ServerCapability) => boolean | undefined
}

export function daemonArtifactHost(options: DaemonArtifactHostOptions): UploaderHost {
	const { orpc, taskId, sessionId, collection, folder, backoff, serverCan } = options
	const findRow = (fileName: string) => collection?.toArray.find((artifact) => artifact.file_name === fileName)
	/** Read during the save, which holds the path, so it is what the folder knows when the file is sent. */
	const withMovedAway = <Body extends { fileName: string }>(body: Body) => {
		const knownMovedAway = folder.knownMovedAway(body.fileName)
		return knownMovedAway.length > 0 ? { ...body, knownMovedAway } : body
	}
	const saveAfterUpload: SaveAfterUploadCalls = {
		requestUpload: (body) => orpc.artifacts.requestUpload(body, { signal: callTimeout(0) }),
		saveUpload: (body) => orpc.artifacts.saveUpload(withMovedAway(body), { signal: callTimeout(0) }),
	}
	return {
		taskId,
		sessionId,
		backoff,
		inParallel: true,
		log: (line) => logger.debug({ taskId, sessionId }, line),
		upsert: (body) => orpc.artifacts.upsert(withMovedAway(body), { signal: callTimeout(body.content.length) }),
		createUpload: (body) => orpc.artifacts.createUpload(withMovedAway(body), { signal: callTimeout(0) }),
		// Until the server says, the newer calls: a server without them answers 404, and the upload takes the older way.
		saveAfterUpload: () => ((serverCan?.('saveAfterUpload') ?? !!serverCan) ? saveAfterUpload : undefined),
		operationFor: ({ name, path }) => ({ type: findRow(name) ? 'Edit' : 'Write', contents: { file_path: path } }),
		findSaved: ({ name, path }) => folder.findSaved(name, path, () => findRow(name)),
		save: ({ name }, { hash }, upload) => folder.save(name, hash, upload),
		frontmatter: readFrontmatter,
		classify: classifyUploadError,
		describe: uploadFailureReason,
	}
}

/** Long enough for 100 KB/s. The file's rows wait for the call, so it can't be left to hang. */
const callTimeout = (bytes: number) => AbortSignal.timeout(60_000 + Math.ceil(bytes / 100))

/**
 * Whatever another try can't fix, such as a bill or a missing permission, refuses that one file. File
 * storage can refuse a URL that has expired, so a try with a new one can work.
 */
export const classifyUploadError: NonNullable<UploaderHost['classify']> = (error) =>
	error instanceof FileStorageError || shouldRetryORPCRequest(error) ? { kind: 'retry-forever' } : { kind: 'skip' }

/** What the API said when it refused an upload, or the error's own message. */
export function uploadFailureReason(error: unknown): string {
	if (getHttpStatus(error) === 413) return 'too large for the server'
	const { data, message } = (error ?? {}) as { data?: { message?: unknown }; message?: unknown }
	if (typeof data?.message === 'string' && data.message) return data.message
	return typeof message === 'string' && message ? message : 'unknown error'
}

/** Empty when there is none, when it isn't valid YAML, or when it is JavaScript, which is never run. */
export function readFrontmatter(content: string): Record<string, unknown> {
	try {
		return parseMatter(content).data
	} catch {
		return {}
	}
}
