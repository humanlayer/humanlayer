/**
 * CodeLayer Agent Hooks
 *
 * PostToolUse hooks for syncing artifacts to the cloud after file operations.
 * Uses shared utilities from ../shared/artifact-sync-utils.ts for:
 * - Tool name normalization (handles both Claude Code and CodeLayer naming)
 * - File syncing (text and binary)
 * - Output formatting
 */

import type {
	ApprovalHook,
	DoneResult,
	PostToolUseHook,
	PostToolUseHookContext,
	PreToolUseHook,
} from '@humanlayer/agentlayer-core'
import type { Session } from '@humanlayer/db/tables/sessions'
import type { TaskWorkflowType, WorktreeTiming } from '@humanlayer/schemas/effect/taskconfiguration'
import { isDefinedError } from '@orpc/client'

import { Sentry } from '@/instrument'
import { extractArtifactSubpath, getArtifactSubpathPrefixes, isArtifactTrashPath } from '@/lib/artifact-subpath'
import {
	doesPatchTouchTaskFiles,
	extractApplyPatchPaths,
	folderNotes,
	formatFolderNotes,
	formatMultiSyncMessage,
	formatSyncMessage,
	formatUploadFailedMessage,
	getMovesFromApplyPatch,
	getOperationType,
	getTaskArtifactPathsFromApplyPatch,
	isApplyPatchTool,
	isEditTool,
	isFileMissing,
	isNewUploadFailure,
	isReadTool,
	isShellTool,
	isWriteTool,
	resolveToolPath,
	type ShellSyncResult,
	type SyncResult,
	syncFileAtPath,
	syncFileOnRead,
	syncShellCreatedArtifacts,
	takeTrashedNote,
	toUploadFailure,
} from '@/lib/artifact-sync-utils'
import { formatArtifactTrashSkipMessage } from '@/lib/artifact-trash'
import { handleSharedFile } from '@/lib/shared-folder-notes'
import type { ISyncManager } from '@/lib/sync-service'
import logger from '@/logger'

import { getWorkflowRoutingContext, getWorkflowRoutingSkillName } from '../claudecode/hooks/workflow-routing-hook'
import type { HookServices } from '../claudecode/types'
import { getFilePath, isArtifactPath } from '../claudecode/whitelist'

function toolOutputToString(output: unknown): string {
	if (typeof output === 'string') return output
	if (typeof output === 'object' && output !== null && 'type' in output) {
		const typedOutput = output as { type: string; value?: unknown; text?: unknown }
		if (typedOutput.type === 'text' && typeof typedOutput.value === 'string') return typedOutput.value
		if (typedOutput.type === 'error-text' && typeof typedOutput.value === 'string') return typedOutput.value
		if (typedOutput.type === 'content' && typeof typedOutput.text === 'string') return typedOutput.text
	}
	return JSON.stringify(output)
}

function isMultimodalOutput(output: unknown): boolean {
	if (typeof output !== 'object' || output === null) return false
	const typedOutput = output as { type?: string; value?: unknown }
	if (typedOutput.type !== 'content' || !Array.isArray(typedOutput.value)) return false
	return typedOutput.value.some(
		(item: unknown) =>
			typeof item === 'object' &&
			item !== null &&
			'type' in item &&
			['image-data', 'file-data'].includes((item as { type: string }).type), // a PDF is file-data
	)
}

// ─────────────────────────────────────────────────────────────────────────────
// Ticket attachment helper
// "Separate the concerns" — Fowler
// ─────────────────────────────────────────────────────────────────────────────

async function attachToTicketTracker(
	result: SyncResult,
	taskId: string,
	ticketId: string | null,
	ticketProvider: string | null,
	services: HookServices,
): Promise<void> {
	if (!ticketId) return
	// Without a cloud origin there is no link to attach.
	const cloudUrl = result.cloudUrl

	if (ticketProvider === 'linear' && cloudUrl) {
		try {
			await services.orpc.integrations.linear.createAttachment({
				issueId: ticketId,
				url: cloudUrl,
				title: result.fileName,
			})
			logger.debug(
				{ ticketId, cloudUrl: result.cloudUrl, fileName: result.fileName },
				'Linear attachment created',
			)
		} catch (err) {
			logger.warn('Failed to create Linear attachment', { err, ticketId })
			Sentry.captureException(err)
		}
	}

	if (ticketProvider === 'jira' && cloudUrl) {
		try {
			await services.orpc.integrations.jira.createRemoteLink({
				issueKey: ticketId,
				url: cloudUrl,
				title: result.fileName,
				globalId: `system=codelayer&id=${result.artifactId}`,
			})
			logger.debug({ issueKey: ticketId, url: result.cloudUrl }, 'Jira remote link attached')
		} catch (err) {
			const defined = isDefinedError(err)
			if (defined && (err as { code: string }).code === 'JIRA_LINK_FAILED') {
				logger.error({ err: (err as { data: unknown }).data, issueKey: ticketId }, 'Jira link failed')
			} else {
				logger.error({ err, issueKey: ticketId }, 'Unexpected Jira error')
			}
			Sentry.captureException(err, { tags: { error_type: 'jira_remote_link_attachment' } })
		}
	}

	if (ticketProvider === 'github') {
		try {
			await services.orpc.integrations.github.syncArtifactBacklink({ taskId })
			logger.debug({ taskId }, 'GitHub artifact backlink synchronized')
		} catch (err) {
			logger.warn({ err, taskId }, 'Failed to synchronize GitHub artifact backlink')
			Sentry.captureException(err, { tags: { error_type: 'github_artifact_backlink' } })
		}
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// Approval Hook (simple pass-through)
// ─────────────────────────────────────────────────────────────────────────────

export function createCodelayerApprovalHook(_services: HookServices, _session: Session, _cwd: string): ApprovalHook {
	return (ctx) => ctx.next()
}

// ─────────────────────────────────────────────────────────────────────────────
// Workflow Routing Hook
// ─────────────────────────────────────────────────────────────────────────────

export function createCodelayerWorkflowRoutingHook(
	workflowType: TaskWorkflowType | null,
	worktreeTiming: WorktreeTiming | null = null,
	isInWorktree = false,
): PostToolUseHook {
	return (ctx) => {
		const skillName = getWorkflowRoutingSkillName(ctx.toolName, ctx.input)
		const routingContext = getWorkflowRoutingContext(workflowType, worktreeTiming, skillName, isInWorktree)

		if (!routingContext) {
			return ctx.done()
		}

		return ctx.done(`${toolOutputToString(ctx.output)}\n\n${routingContext}`)
	}
}

/** The tool's own output, with what the scan of the task folder did. */
function reportFolderSync(
	ctx: Pick<PostToolUseHookContext, 'output' | 'done'>,
	{ synced, ...result }: ShellSyncResult,
): DoneResult {
	const isWorthMentioning = synced.length > 0 || folderNotes(result).length > 0
	if (!isWorthMentioning || isMultimodalOutput(ctx.output)) return ctx.done()
	return ctx.done(formatFolderNotes(formatMultiSyncMessage(toolOutputToString(ctx.output), synced), result))
}

/** The tool's own output, with a note about the shared folder that the file is in. */
function sharedFileResult(ctx: Pick<PostToolUseHookContext, 'output' | 'done'>, note: string): DoneResult {
	if (isMultimodalOutput(ctx.output)) return ctx.done()
	return ctx.done(`${toolOutputToString(ctx.output)}\n\n<system-reminder>\n${note}\n</system-reminder>`)
}

/** The tool's own output, with a note that the file didn't reach the cloud, unless the agent heard of this version. */
async function uploadFailedResult(
	ctx: Pick<PostToolUseHookContext, 'output' | 'done'>,
	syncManager: ISyncManager,
	path: string,
	fileName: string | null,
	error: unknown,
): Promise<DoneResult> {
	// Text can't be added to an image. The next shell command tries the upload again, and reports it.
	if (!fileName || isMultimodalOutput(ctx.output)) return ctx.done()
	const failure = toUploadFailure(fileName, error)
	if (!(await isNewUploadFailure(syncManager.notices, path, failure))) return ctx.done()
	return ctx.done(formatUploadFailedMessage(toolOutputToString(ctx.output), [failure]))
}

/**
 * Adds to a file tool's output where the agent's edits are that rows from the cloud put in the trash.
 * Commands hear it from their scan. The hook it wraps runs after every tool, so it covers reads too.
 */
function withTrashedNote(syncManager: ISyncManager, hook: PostToolUseHook): PostToolUseHook {
	return async (ctx) => {
		const result = await hook(ctx)
		const { toolName } = ctx
		const isFileTool = [isWriteTool, isEditTool, isReadTool].some((is) => is(toolName))
		const output = result.mutatedResult ?? ctx.output
		if (!isFileTool || isMultimodalOutput(output)) return result
		const note = takeTrashedNote(syncManager)
		if (note === undefined) return result
		return ctx.done(`${toolOutputToString(output)}\n\n<system-reminder>\n${note}\n</system-reminder>`)
	}
}

/**
 * The sync hook below hears when a command ended, also with an error. One that could not start is forgotten
 * when the run ends. Other sessions share the task's folder.
 */
export function createCodelayerCommandStartHook(syncManager: ISyncManager): PreToolUseHook {
	return (ctx) => {
		if (isShellTool(ctx.toolName)) syncManager.commandStarted(ctx.toolCallId)
		return ctx.next()
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// Write/Edit Sync Hook
// "The composed method should read like a series of steps" — Fowler
// Handles: write, edit, multi_edit, apply_patch
// ─────────────────────────────────────────────────────────────────────────────

export function createCodelayerArtifactSyncHook(
	syncManager: ISyncManager,
	sessionId: string,
	cwd: string,
	taskId: string,
	taskSlug: string | null,
	ticketId: string | null,
	ticketProvider: string | null,
	services: HookServices,
): PostToolUseHook {
	logger.debug({ sessionId, cwd, taskId, taskSlug, ticketId, ticketProvider }, 'CodeLayer artifact sync hook created')

	const artifactSubpathPrefixes = getArtifactSubpathPrefixes(cwd, taskId, taskSlug)

	return withTrashedNote(syncManager, async (ctx) => {
		const toolName = ctx.toolName

		// Shell commands (cp, screenshots, scripts) leave files with no tool input
		// naming them; diff the task directory to catch them.
		if (isShellTool(toolName)) {
			syncManager.commandEnded(ctx.toolCallId)
			try {
				const result = await syncShellCreatedArtifacts({
					syncManager,
					sessionId,
					cwd,
					taskId,
					taskSlug,
				})
				for (const synced of result.synced) {
					await attachToTicketTracker(synced, taskId, ticketId, ticketProvider, services)
				}
				return reportFolderSync(ctx, result)
			} catch (error) {
				logger.error({ err: error, sessionId, taskId }, 'Artifact directory scan after shell command failed')
				Sentry.captureException(error, { tags: { session_id: sessionId } })
				return ctx.done()
			}
		}

		// A patch can also move and delete files, so it is followed by the same scan.
		if (isApplyPatchTool(toolName)) {
			if (!taskSlug) {
				logger.debug({ sessionId }, 'apply_patch skipped: no task slug')
				return ctx.done()
			}
			return handleApplyPatch(
				ctx,
				syncManager,
				sessionId,
				cwd,
				taskSlug,
				artifactSubpathPrefixes,
				ticketId,
				ticketProvider,
				taskId,
				services,
			)
		}

		// Only handle write/edit tools
		if (!isWriteTool(toolName) && !isEditTool(toolName)) {
			return ctx.done()
		}

		const filePath = getFilePath(ctx.input)
		if (!filePath || !isArtifactPath(filePath, cwd)) {
			return ctx.done()
		}
		const resolvedFilePath = resolveToolPath(filePath, cwd)
		if (isArtifactTrashPath(resolvedFilePath, artifactSubpathPrefixes)) {
			logger.debug({ sessionId, filePath, taskId }, 'Artifact sync skipped for reserved trash path')
			if (isMultimodalOutput(ctx.output)) return ctx.done()
			return ctx.done(formatArtifactTrashSkipMessage(toolOutputToString(ctx.output)))
		}

		const operationType = getOperationType(toolName)
		if (!operationType) {
			return ctx.done()
		}

		logger.info({ sessionId, filePath, toolName, operationType }, 'Artifact sync triggered')

		try {
			const fileName = extractArtifactSubpath(resolvedFilePath, artifactSubpathPrefixes)
			const sharedNote = fileName ? await handleSharedFile(fileName, 'write', syncManager) : undefined
			if (sharedNote !== undefined) return sharedFileResult(ctx, sharedNote)

			if (isWriteTool(toolName) && typeof (ctx.input as { content?: unknown }).content !== 'string') {
				logger.warn({ sessionId, filePath }, 'Write tool missing content')
				return ctx.done()
			}

			const result = await syncFileAtPath(
				resolvedFilePath,
				operationType,
				syncManager,
				sessionId,
				artifactSubpathPrefixes,
			)

			await attachToTicketTracker(result, taskId, ticketId, ticketProvider, services)

			return ctx.done(
				formatSyncMessage(
					toolOutputToString(ctx.output),
					result.cloudUrl,
					result.designQuestionsResolved,
					result.documentType,
				),
			)
		} catch (error) {
			if (isFileMissing(error)) {
				logger.debug({ filePath, sessionId }, 'Artifact file not found, skipping')
				return ctx.done()
			}
			logger.error({ err: error, sessionId, filePath, toolName }, 'Artifact sync failed')
			Sentry.captureException(error, { tags: { session_id: sessionId }, extra: { filePath, toolName } })
			const fileName = extractArtifactSubpath(resolvedFilePath, artifactSubpathPrefixes)
			return uploadFailedResult(ctx, syncManager, resolvedFilePath, fileName, error)
		}
	})
}

// ─────────────────────────────────────────────────────────────────────────────
// apply_patch handler
// Syncs the task folder if the patch text references it
// ─────────────────────────────────────────────────────────────────────────────

async function handleApplyPatch(
	ctx: {
		input: Record<string, unknown>
		output: PostToolUseHookContext['output']
		done: PostToolUseHookContext['done']
	},
	syncManager: ISyncManager,
	sessionId: string,
	cwd: string,
	taskSlug: string,
	artifactSubpathPrefixes: string[],
	ticketId: string | null,
	ticketProvider: string | null,
	taskId: string,
	services: HookServices,
): Promise<DoneResult> {
	logger.info({ sessionId, taskSlug }, 'apply_patch detected, filtering artifact paths from patch text')

	try {
		const trashPathReferenced = extractApplyPatchPaths(ctx.input)
			.map((filePath) => resolveToolPath(filePath, cwd))
			.some((filePath) => isArtifactTrashPath(filePath, artifactSubpathPrefixes))
		const artifactFiles = getTaskArtifactPathsFromApplyPatch(ctx.input, cwd, taskId, taskSlug)
		if (!doesPatchTouchTaskFiles(ctx.input, cwd, taskId, taskSlug)) {
			logger.debug({ sessionId, taskSlug }, 'No artifact files referenced by apply_patch')
			return trashPathReferenced
				? ctx.done(formatArtifactTrashSkipMessage(toolOutputToString(ctx.output)))
				: ctx.done()
		}

		const result = await syncShellCreatedArtifacts({
			syncManager,
			sessionId,
			cwd,
			taskId,
			taskSlug,
			editedPaths: artifactFiles,
			movedPaths: getMovesFromApplyPatch(ctx.input, cwd),
		})
		for (const synced of result.synced) {
			await attachToTicketTracker(synced, taskId, ticketId, ticketProvider, services)
		}
		logger.info(
			{ sessionId, syncedCount: result.synced.length, failedCount: result.failed.length },
			'apply_patch artifact sync complete',
		)
		const report = reportFolderSync(ctx, result)
		if (!trashPathReferenced) return report
		return ctx.done(formatArtifactTrashSkipMessage(toolOutputToString(report.mutatedResult ?? ctx.output)))
	} catch (error) {
		logger.error({ err: error, sessionId }, 'apply_patch artifact scan failed')
		Sentry.captureException(error, { tags: { session_id: sessionId } })
		return ctx.done()
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// Read Sync Hook
// Syncs artifacts when files in artifact directories are read
// ─────────────────────────────────────────────────────────────────────────────

export function createCodelayerArtifactReadSyncHook(
	syncManager: ISyncManager,
	sessionId: string,
	cwd: string,
	taskId: string,
	taskSlug: string | null,
): PostToolUseHook {
	logger.debug({ sessionId, cwd, taskId, taskSlug }, 'CodeLayer artifact read sync hook created')
	const artifactSubpathPrefixes = getArtifactSubpathPrefixes(cwd, taskId, taskSlug)

	return async (ctx) => {
		if (!isReadTool(ctx.toolName)) {
			return ctx.done()
		}

		const filePath = getFilePath(ctx.input)
		if (!filePath || !isArtifactPath(filePath, cwd)) {
			return ctx.done()
		}
		const resolvedFilePath = resolveToolPath(filePath, cwd)
		if (isArtifactTrashPath(resolvedFilePath, artifactSubpathPrefixes)) {
			logger.debug({ sessionId, filePath, taskId }, 'Artifact read sync skipped for reserved trash path')
			if (isMultimodalOutput(ctx.output)) return ctx.done()
			return ctx.done(formatArtifactTrashSkipMessage(toolOutputToString(ctx.output)))
		}

		logger.info({ sessionId, filePath }, 'Artifact read sync triggered')

		try {
			const fileName = extractArtifactSubpath(resolvedFilePath, artifactSubpathPrefixes)
			if (!fileName) {
				logger.debug(
					{ sessionId, filePath, taskId, taskSlug },
					'Artifact path did not resolve to a task subpath',
				)
				return ctx.done()
			}

			const sharedNote = await handleSharedFile(fileName, 'read', syncManager)
			if (sharedNote !== undefined) return sharedFileResult(ctx, sharedNote)

			const result = await syncFileOnRead(resolvedFilePath, fileName, syncManager, sessionId)
			// Don't mutate multimodal outputs (e.g., image data) - can't append text to binary content
			if (isMultimodalOutput(ctx.output)) return ctx.done()
			return ctx.done(
				formatSyncMessage(
					toolOutputToString(ctx.output),
					result.cloudUrl,
					result.designQuestionsResolved,
					result.documentType,
				),
			)
		} catch (error) {
			if (isFileMissing(error)) {
				logger.debug({ filePath, sessionId }, 'Artifact file not found, skipping')
				return ctx.done()
			}
			logger.error({ err: error, sessionId, filePath }, 'Artifact read sync failed')
			Sentry.captureException(error, { tags: { session_id: sessionId }, extra: { filePath } })
			const fileName = extractArtifactSubpath(resolvedFilePath, artifactSubpathPrefixes)
			return uploadFailedResult(ctx, syncManager, resolvedFilePath, fileName, error)
		}
	}
}
