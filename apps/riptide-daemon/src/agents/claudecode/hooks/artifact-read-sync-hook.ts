import { resolve } from 'node:path'

import type { HookCallback, HookInput, HookJSONOutput } from '@anthropic-ai/claude-agent-sdk'

import { Sentry } from '@/instrument'
import { extractArtifactSubpath, getArtifactSubpathPrefixes, isArtifactTrashPath } from '@/lib/artifact-subpath'
import {
	buildDesignResolvedTemplateContext,
	isFileMissing,
	newUploadFailedNote,
	resolveToolPath,
	syncFileOnRead,
} from '@/lib/artifact-sync-utils'
import { ARTIFACT_TRASH_SKIP_CONTEXT } from '@/lib/artifact-trash'
import { handleSharedFile } from '@/lib/shared-folder-notes'
import type { ISyncManager } from '@/lib/sync-service'
import logger from '@/logger'

import { getFilePath, isArtifactPath } from '../whitelist'
import { withTrashedNote } from './artifact-sync-hook'
import { artifactSyncedNote, getArtifactCloudUrl } from './artifact-url'

export interface ArtifactReadSyncHookDeps {
	getArtifactCloudUrl?: (artifactId: string) => string | undefined
}

/**
 * Creates a PostToolUse hook that syncs artifacts to the database when files in rpi/ are read.
 *
 * Uploads only content the cloud doesn't have: a file it never saw, or one that changed on disk. A
 * file that is merely older than the cloud's version is left for the task folder to update.
 *
 * @param syncManager - The session-scoped sync manager for upserting artifacts
 * @param sessionId - The current session ID (for logging)
 * @param cwd - The working directory for path resolution
 */
export function createArtifactReadSyncHook(
	syncManager: ISyncManager,
	sessionId: string,
	cwd: string,
	taskId: string,
	taskSlug: string | null,
	deps: ArtifactReadSyncHookDeps = {},
): HookCallback {
	const getArtifactCloudUrlFn = deps.getArtifactCloudUrl ?? getArtifactCloudUrl

	const hook = async (
		input: HookInput,
		_toolUseID: string | undefined,
		options: { signal: AbortSignal },
	): Promise<HookJSONOutput> => {
		// Only handle PostToolUse events
		if (input.hook_event_name !== 'PostToolUse') {
			return { continue: true }
		}

		// Extract file path from tool input
		const filePath = getFilePath(input.tool_input)
		if (!filePath) {
			return { continue: true }
		}

		// Only sync files in rpi/ directory
		if (!isArtifactPath(filePath, cwd)) {
			return { continue: true }
		}

		// Check abort signal
		if (options.signal.aborted) {
			return { continue: true }
		}

		let fileName: string | null = null
		try {
			const resolvedFilePath = filePath.startsWith('/') ? filePath : resolve(cwd, filePath)
			const subpathPrefixes = getArtifactSubpathPrefixes(cwd, taskId, taskSlug)
			if (isArtifactTrashPath(resolvedFilePath, subpathPrefixes)) {
				logger.debug({ sessionId, filePath, taskId }, 'Artifact read sync skipped for reserved trash path')
				return {
					continue: true,
					hookSpecificOutput: {
						hookEventName: 'PostToolUse',
						additionalContext: ARTIFACT_TRASH_SKIP_CONTEXT,
					},
				}
			}
			fileName = extractArtifactSubpath(resolvedFilePath, subpathPrefixes)
			if (!fileName) {
				logger.debug(
					{ sessionId, filePath, taskId, taskSlug },
					'Artifact path did not resolve to a task subpath',
				)
				return { continue: true }
			}

			const sharedNote = await handleSharedFile(fileName, 'read', syncManager)
			if (sharedNote !== undefined) {
				return {
					continue: true,
					hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: sharedNote },
				}
			}

			const { artifactId, designQuestionsResolved, documentType } = await syncFileOnRead(
				resolvedFilePath,
				fileName,
				syncManager,
				sessionId,
				input.tool_input as Record<string, unknown>,
			)
			return {
				continue: true,
				hookSpecificOutput: {
					hookEventName: 'PostToolUse',
					additionalContext: `${artifactSyncedNote(getArtifactCloudUrlFn(artifactId))}${buildDesignResolvedTemplateContext(designQuestionsResolved, documentType)}`,
				},
			}
		} catch (error) {
			if (isFileMissing(error)) {
				logger.debug({ filePath, sessionId }, 'Artifact file not found, skipping sync')
				return { continue: true }
			}
			// Non-blocking: log error but don't interrupt session
			logger.error({ err: error, sessionId, filePath }, 'Failed to sync artifact on read')
			Sentry.captureException(error, {
				tags: { session_id: sessionId },
				extra: { filePath },
			})
			if (!fileName) return { continue: true }
			const note = await newUploadFailedNote(syncManager, resolveToolPath(filePath, cwd), fileName, error)
			if (note === undefined) return { continue: true }
			return { continue: true, hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: note } }
		}
	}
	return withTrashedNote(syncManager, hook)
}
