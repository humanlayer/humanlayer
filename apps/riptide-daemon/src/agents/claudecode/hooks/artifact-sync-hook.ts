import { resolve } from 'node:path'

import type { HookCallback, HookInput, HookJSONOutput } from '@anthropic-ai/claude-agent-sdk'
import { isDefinedError } from '@orpc/client'

import { Sentry } from '@/instrument'
import { extractArtifactSubpath, getArtifactSubpathPrefixes, isArtifactTrashPath } from '@/lib/artifact-subpath'
import {
	buildDesignResolvedTemplateContext,
	isFileMissing,
	isTextFile,
	newUploadFailedNote,
	resolveToolPath,
	syncFileAtPath,
	takeTrashedNote,
} from '@/lib/artifact-sync-utils'
import { ARTIFACT_TRASH_SKIP_CONTEXT } from '@/lib/artifact-trash'
import { handleSharedFile } from '@/lib/shared-folder-notes'
import type { ISyncManager } from '@/lib/sync-service'
import logger from '@/logger'

import type { HookServices } from '../types'
import { getFilePath, isArtifactPath } from '../whitelist'
import { artifactSyncedNote, getArtifactCloudUrl } from './artifact-url'

export interface ArtifactSyncHookDeps {
	getArtifactCloudUrl?: (artifactId: string) => string | undefined
	createLinearAttachment?: HookServices['orpc']['integrations']['linear']['createAttachment']
	createJiraRemoteLink?: HookServices['orpc']['integrations']['jira']['createRemoteLink']
	syncGitHubArtifactBacklink?: HookServices['orpc']['integrations']['github']['syncArtifactBacklink']
}

/**
 * Extracts tool name from HookInput if available.
 */
function getToolName(input: HookInput): string | undefined {
	return (input as { tool_name?: string }).tool_name
}

/** Whether a Write tool's input has the file's content, so the tool wrote something. */
function hasWriteContent(toolInput: unknown): boolean {
	const { content } = (toolInput ?? {}) as { content?: unknown }
	return typeof content === 'string' && content !== ''
}

/** Adds to a hook's answer where the agent's edits are that rows from the cloud put in the trash. */
export function withTrashedNote(syncManager: Pick<ISyncManager, 'takeTrashed'>, hook: HookCallback): HookCallback {
	return async (input, toolUseID, options) => {
		const output = await hook(input, toolUseID, options)
		if (input.hook_event_name !== 'PostToolUse' || options.signal.aborted || 'async' in output) return output
		const note = takeTrashedNote(syncManager)
		if (note === undefined) return output
		const { hookSpecificOutput: before } = output
		const context = before?.hookEventName === 'PostToolUse' ? before.additionalContext : undefined
		const additionalContext = context ? `${context}\n\n${note}` : note
		return { ...output, hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext } }
	}
}

/**
 * Creates a PostToolUse hook that syncs artifacts to the database when files in rpi/ are written.
 *
 * @param syncManager - The session-scoped sync manager for upserting artifacts
 * @param sessionId - The current session ID (for logging)
 * @param cwd - The working directory for path resolution
 * @param ticketId - The ticket ID for link attachment (null if no ticket)
 * @param ticketProvider - The ticket provider ('linear', 'jira', or null)
 * @param services - Injectable services (oRPC client for integration calls)
 */
export function createArtifactSyncHook(
	syncManager: ISyncManager,
	sessionId: string,
	cwd: string,
	taskId: string,
	taskSlug: string | null,
	ticketId: string | null,
	ticketProvider: string | null = null,
	services: HookServices | undefined,
	deps: ArtifactSyncHookDeps = {},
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

		const toolName = getToolName(input)
		let filePath: string | undefined
		let fileName: string | null = null

		// Check abort signal
		if (options.signal.aborted) {
			return { continue: true }
		}

		try {
			// Extract file path from tool input
			filePath = getFilePath(input.tool_input)
			if (!filePath) {
				return { continue: true }
			}

			// Only sync files in rpi/ directory
			if (!isArtifactPath(filePath, cwd)) {
				return { continue: true }
			}

			logger.info({ sessionId, filePath, toolName }, 'Artifact sync hook triggered for rpi file')

			const resolvedFilePath = filePath.startsWith('/') ? filePath : resolve(cwd, filePath)
			const subpathPrefixes = getArtifactSubpathPrefixes(cwd, taskId, taskSlug)
			if (isArtifactTrashPath(resolvedFilePath, subpathPrefixes)) {
				logger.debug({ sessionId, filePath, taskId }, 'Artifact sync skipped for reserved trash path')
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

			const sharedNote = await handleSharedFile(fileName, 'write', syncManager)
			if (sharedNote !== undefined) {
				return {
					continue: true,
					hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: sharedNote },
				}
			}

			let operationType: 'Write' | 'Edit' | 'MultiEdit'
			if (toolName === 'Write' || toolName === 'Edit' || toolName === 'MultiEdit') {
				operationType = toolName
			} else {
				logger.warn({ toolName, sessionId }, 'Unexpected tool name in artifact sync hook')
				Sentry.captureMessage(`Unexpected tool name in artifact sync hook: ${toolName}`, {
					level: 'warning',
					extra: { sessionId, toolName },
				})
				operationType = 'Edit'
			}

			if (operationType === 'Write' && isTextFile(fileName) && !hasWriteContent(input.tool_input)) {
				logger.warn({ sessionId, filePath }, 'Write tool missing content in tool_input')
				return { continue: true }
			}

			const { artifactId, designQuestionsResolved, documentType } = await syncFileAtPath(
				resolvedFilePath,
				operationType,
				syncManager,
				sessionId,
				subpathPrefixes,
				input.tool_input as Record<string, unknown>,
			)
			const cloudUrl = getArtifactCloudUrlFn(artifactId)

			if (!isTextFile(fileName)) {
				if (ticketProvider === 'github') {
					try {
						const syncGitHubArtifactBacklink =
							deps.syncGitHubArtifactBacklink ?? services?.orpc.integrations.github.syncArtifactBacklink
						if (!syncGitHubArtifactBacklink) throw new Error('GitHub artifact backlink API is unavailable')
						await syncGitHubArtifactBacklink({ taskId })
					} catch (error) {
						logger.warn({ err: error, taskId }, 'Failed to synchronize GitHub artifact backlink')
						Sentry.captureException(error, { tags: { error_type: 'github_artifact_backlink' } })
					}
				}

				return {
					continue: true,
					hookSpecificOutput: {
						hookEventName: 'PostToolUse',
						additionalContext: `${artifactSyncedNote(cloudUrl)}`,
					},
				}
			}

			// Attach cloud URL to Linear ticket via oRPC (Linear path)
			if (ticketId && cloudUrl && ticketProvider === 'linear') {
				try {
					const createLinearAttachment =
						deps.createLinearAttachment ?? services?.orpc.integrations.linear.createAttachment
					if (!createLinearAttachment) throw new Error('Linear attachment API is unavailable')
					await createLinearAttachment({
						issueId: ticketId,
						url: cloudUrl,
						title: fileName,
					})
					logger.debug({ ticketId, cloudUrl, fileName }, 'Linear attachment created via oRPC')
				} catch (err) {
					// Non-blocking: attachment failures must not affect artifact sync
					logger.warn('Failed to create Linear attachment via oRPC', { err, ticketId })
					Sentry.captureException(err)
				}
			}

			// Attach cloud URL to Jira issue as remote link (Jira path)
			if (ticketId && cloudUrl && ticketProvider === 'jira') {
				try {
					const createJiraRemoteLink =
						deps.createJiraRemoteLink ?? services?.orpc.integrations.jira.createRemoteLink
					if (!createJiraRemoteLink) throw new Error('Jira remote-link API is unavailable')
					await createJiraRemoteLink({
						issueKey: ticketId,
						url: cloudUrl,
						title: fileName,
						globalId: `system=codelayer&id=${artifactId}`,
					})
					logger.debug({ issueKey: ticketId, url: cloudUrl }, 'Attached remote link to Jira issue')
				} catch (err) {
					const defined = isDefinedError(err)
					if (defined && (err as { code: string }).code === 'JIRA_LINK_FAILED') {
						logger.error(
							{ err: (err as { data: unknown }).data, issueKey: ticketId },
							'Jira remote link attachment failed',
						)
					} else {
						logger.error(
							{ err, issueKey: ticketId },
							'Unexpected error attaching remote link to Jira issue',
						)
					}
					Sentry.captureException(err, { tags: { error_type: 'jira_remote_link_attachment' } })
				}
			}

			if (ticketProvider === 'github') {
				try {
					const syncGitHubArtifactBacklink =
						deps.syncGitHubArtifactBacklink ?? services?.orpc.integrations.github.syncArtifactBacklink
					if (!syncGitHubArtifactBacklink) throw new Error('GitHub artifact backlink API is unavailable')
					await syncGitHubArtifactBacklink({ taskId })
					logger.debug({ taskId }, 'GitHub artifact backlink synchronized via oRPC')
				} catch (error) {
					logger.warn({ err: error, taskId }, 'Failed to synchronize GitHub artifact backlink')
					Sentry.captureException(error, { tags: { error_type: 'github_artifact_backlink' } })
				}
			}

			return {
				continue: true,
				hookSpecificOutput: {
					hookEventName: 'PostToolUse',
					additionalContext: `${artifactSyncedNote(cloudUrl)}${buildDesignResolvedTemplateContext(designQuestionsResolved, documentType)}`,
				},
			}
		} catch (error) {
			if (isFileMissing(error)) {
				logger.debug({ filePath, sessionId }, 'Artifact file not found, skipping sync')
				return { continue: true }
			}
			// Non-blocking: log error but don't interrupt session
			logger.error({ err: error, sessionId, filePath, toolName }, 'Failed to sync artifact')
			Sentry.captureException(error, {
				tags: { session_id: sessionId },
				extra: { filePath, toolName },
			})
			if (!fileName || !filePath) return { continue: true }
			const note = await newUploadFailedNote(syncManager, resolveToolPath(filePath, cwd), fileName, error)
			if (note === undefined) return { continue: true }
			return { continue: true, hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: note } }
		}
	}
	return withTrashedNote(syncManager, hook)
}
