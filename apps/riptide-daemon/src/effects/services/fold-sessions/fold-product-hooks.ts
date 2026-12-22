import {
	applyPatchToolContract,
	CurrentToolCall,
	editToolContract,
	type FoldTool,
	PostToolUseHookDecision,
	readToolContract,
	skillToolContract,
	ToolResultFailure,
	ToolResultMultipart,
	ToolResultText,
	ToolResultTextPart,
	type PostToolUseHook,
	type PostToolUseHookInput,
	writeToolContract,
} from '@humanlayer/fold-core'
import type { TaskWorkflowType, WorktreeTiming } from '@humanlayer/schemas/effect/taskconfiguration'
import * as Sentry from '@sentry/bun'
import { Cause, Data, Effect, Predicate, Schema } from 'effect'

import { getWorkflowRoutingContext } from '@/agents/claudecode/hooks/workflow-routing-hook'
import { isArtifactPath } from '@/agents/claudecode/whitelist'
import { extractArtifactSubpath, getArtifactSubpathPrefixes } from '@/lib/artifact-subpath'
import {
	doesPatchTouchTaskFiles,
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
	syncFileAtPath,
	syncFileOnRead,
	syncShellCreatedArtifacts,
	type SyncResult,
	takeTrashedNote,
	toUploadFailure,
	type UploadFailure,
} from '@/lib/artifact-sync-utils'
import { recordAttributedAgentActivity } from '@/lib/git/commit-attribution'
import { handleSharedFile } from '@/lib/shared-folder-notes'
import type { ISyncManager } from '@/lib/sync-service-types'

import { DaemonApi } from '../daemon-api/daemon-api.service'
import type { GitCommandRunnerRequirements } from '../task-diff/git-command-runner.service'
import { TaskDiffServiceRegistry } from '../task-diff/task-diff-service-registry.service'

const KeepPostToolUseResult = PostToolUseHookDecision.members[0]
const ReplacePostToolUseResult = PostToolUseHookDecision.members[1]
const keepToolResult = KeepPostToolUseResult.make({})

const appendContextToToolResult = Effect.fn('fold.hooks.append_context_to_tool_result')(function* (input: {
	readonly toolName: string
	readonly result: unknown
	readonly context: string
}) {
	if (input.toolName === skillToolContract.name) {
		const result = yield* Schema.decodeUnknownEffect(skillToolContract.success)(input.result)
		return ReplacePostToolUseResult.make({
			result: { ...result, text: `${result.text}\n\n${input.context}` },
			isFailure: false,
		})
	}
	if (isReadTool(input.toolName)) {
		const result = yield* Schema.decodeUnknownEffect(readToolContract.success)(input.result)
		const contextPart = ToolResultTextPart.make({ text: input.context })
		const content = Predicate.isTagged(result, 'text')
			? [ToolResultTextPart.make({ text: result.text }), contextPart]
			: [...result.content, contextPart]
		return ReplacePostToolUseResult.make({
			result: ToolResultMultipart.make({ content }),
			isFailure: false,
		})
	}
	const contract = isWriteTool(input.toolName)
		? writeToolContract
		: isApplyPatchTool(input.toolName)
			? applyPatchToolContract
			: editToolContract
	const result = yield* Schema.decodeUnknownEffect(contract.success)(input.result)
	return ReplacePostToolUseResult.make({
		result: { ...result, text: `${result.text}\n\n${input.context}` },
		isFailure: false,
	})
})

const decodeFileToolInput = Effect.fn('fold.hooks.decode_file_tool_input')(function* (input: PostToolUseHookInput) {
	if (isReadTool(input.toolName)) {
		const decoded = yield* Schema.decodeUnknownEffect(readToolContract.parameters)(input.executedInput)
		return { path: decoded.path, content: undefined }
	}
	if (isWriteTool(input.toolName)) {
		const decoded = yield* Schema.decodeUnknownEffect(writeToolContract.parameters)(input.executedInput)
		return { path: decoded.path, content: decoded.content }
	}
	const decoded = yield* Schema.decodeUnknownEffect(editToolContract.parameters)(input.executedInput)
	return { path: decoded.path, content: undefined }
})

const runProductHookBestEffort = <E, R>(
	input: { readonly sessionId: string; readonly hookName: string },
	effect: Effect.Effect<typeof PostToolUseHookDecision.Type, E, R>,
) => runBestEffort(input, keepToolResult, effect)

const runBestEffort = <A, E, R>(
	input: { readonly sessionId: string; readonly hookName: string },
	fallback: A,
	effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, never, R> =>
	effect.pipe(
		Effect.catchCause((cause) =>
			Effect.logError('Fold product hook failed', cause).pipe(
				Effect.annotateLogs({ sessionId: input.sessionId, hookName: input.hookName }),
				Effect.andThen(
					Effect.sync(() =>
						Sentry.captureException(Cause.squash(cause), {
							tags: { error_type: 'fold_product_hook', hook_name: input.hookName },
							extra: { cause: Cause.pretty(cause), sessionId: input.sessionId },
						}),
					),
				),
				Effect.as(fallback),
			),
		),
	)

const captureArtifactTicketAttachmentFailure = (input: {
	readonly taskId: string
	readonly ticketProvider: string | null
	readonly cause: Cause.Cause<unknown>
}) =>
	Effect.logError('Fold artifact ticket attachment failed', input.cause).pipe(
		Effect.annotateLogs({ taskId: input.taskId, ticketProvider: input.ticketProvider ?? 'none' }),
		Effect.andThen(
			Effect.sync(() =>
				Sentry.captureException(Cause.squash(input.cause), {
					tags: {
						error_type: 'fold_artifact_ticket_attachment',
						ticket_provider: input.ticketProvider ?? 'none',
					},
					extra: { cause: Cause.pretty(input.cause), taskId: input.taskId },
				}),
			),
		),
	)

const attachSynchronizedArtifactToTicket = Effect.fn('fold.artifacts.attach_to_ticket')(function* (input: {
	readonly taskId: string
	readonly ticketId: string | null
	readonly ticketProvider: string | null
	readonly result: SyncResult
}) {
	if (input.ticketId === null) return
	const ticketId = input.ticketId
	// Without a cloud origin there is no link to attach.
	const cloudUrl = input.result.cloudUrl
	const daemonApi = yield* DaemonApi
	const attachment = Effect.gen(function* () {
		if (input.ticketProvider === 'linear' && cloudUrl) {
			yield* daemonApi.createLinearAttachment({
				issueId: ticketId,
				url: cloudUrl,
				title: input.result.fileName,
			})
			return
		}
		if (input.ticketProvider === 'jira' && cloudUrl) {
			yield* daemonApi.createJiraRemoteLink({
				issueKey: ticketId,
				url: cloudUrl,
				title: input.result.fileName,
				globalId: `system=codelayer&id=${input.result.artifactId}`,
			})
			return
		}
		if (input.ticketProvider === 'github') {
			yield* daemonApi.syncGitHubArtifactBacklink({ taskId: input.taskId })
		}
	})

	yield* attachment.pipe(
		Effect.catchCause((cause) =>
			captureArtifactTicketAttachmentFailure({
				taskId: input.taskId,
				ticketProvider: input.ticketProvider,
				cause,
			}),
		),
	)
})

const attachAllToTicket = (
	ticket: {
		readonly taskId: string
		readonly ticketId: string | null
		readonly ticketProvider: string | null
	},
	results: ReadonlyArray<SyncResult>,
) =>
	Effect.forEach(
		results,
		(result) =>
			attachSynchronizedArtifactToTicket({
				taskId: ticket.taskId,
				ticketId: ticket.ticketId,
				ticketProvider: ticket.ticketProvider,
				result,
			}),
		{ discard: true },
	)

/** The file is gone, for example because another program deleted it. */
class ArtifactFileMissingError extends Data.TaggedError('ArtifactFileMissingError')<{ readonly fileName: string }> {}

/** The file didn't reach the cloud. Only this host has it. */
class ArtifactUploadError extends Data.TaggedError('ArtifactUploadError')<{
	readonly fileName: string
	/** For the agent to read. */
	readonly reason: string
	readonly willRetry: boolean
	readonly cause: unknown
}> {}

const uploadArtifact = Effect.fn('fold.artifacts.upload')(function* (input: {
	readonly fileName: string
	readonly sessionId: string
	readonly upload: () => Promise<SyncResult>
}) {
	return yield* Effect.tryPromise({
		try: input.upload,
		catch: (cause) =>
			isFileMissing(cause)
				? new ArtifactFileMissingError({ fileName: input.fileName })
				: new ArtifactUploadError({ ...toUploadFailure(input.fileName, cause), cause }),
	}).pipe(
		Effect.tapErrorTag('ArtifactUploadError', ({ cause }) =>
			Effect.logError('Fold artifact upload failed', cause).pipe(
				Effect.annotateLogs({ sessionId: input.sessionId, fileName: input.fileName }),
				Effect.andThen(
					Effect.sync(() =>
						Sentry.captureException(cause, {
							tags: { error_type: 'fold_artifact_upload', session_id: input.sessionId },
							extra: { fileName: input.fileName },
						}),
					),
				),
			),
		),
	)
})

/** The tool's own result, with a note that the file didn't reach the cloud, unless the agent heard of this version. */
const reportFailedUpload = Effect.fn('fold.artifacts.report_failed_upload')(function* (input: {
	readonly hookInput: PostToolUseHookInput
	readonly syncManager: ISyncManager
	readonly path: string
	readonly failure: UploadFailure
}) {
	const { fileName, reason, willRetry } = input.failure
	const failure = { fileName, reason, willRetry }
	const isNew = yield* Effect.promise(() => isNewUploadFailure(input.syncManager.notices, input.path, failure))
	if (!isNew) return keepToolResult
	return yield* appendContextToToolResult({
		toolName: input.hookInput.toolName,
		result: input.hookInput.result,
		context: formatUploadFailedMessage('', [failure]).trim(),
	})
})

/** Adds to a file tool's result where the agent's edits are that rows from the cloud put in the trash. Commands hear it from their scan. */
const addTrashedNote = Effect.fn('fold.artifacts.add_trashed_note')(function* (input: {
	readonly hookInput: PostToolUseHookInput
	readonly syncManager: ISyncManager
	readonly decision: typeof PostToolUseHookDecision.Type
}) {
	const { hookInput, decision } = input
	if (hookInput.isFailure) return decision
	const note = takeTrashedNote(input.syncManager)
	if (note === undefined) return decision
	const result = Predicate.isTagged(decision, 'replace') ? decision.result : hookInput.result
	return yield* appendContextToToolResult({ toolName: hookInput.toolName, result, context: note })
})

const synchronizeWrittenArtifact = Effect.fn('fold.artifacts.synchronize_write')(function* (input: {
	readonly hookInput: PostToolUseHookInput
	readonly syncManager: ISyncManager
	readonly sessionId: string
	readonly workingDirectory: string
	readonly taskId: string
	readonly taskSlug: string | null
	readonly ticketId: string | null
	readonly ticketProvider: string | null
}) {
	if (input.hookInput.isFailure) return keepToolResult
	const prefixes = getArtifactSubpathPrefixes(input.workingDirectory, input.taskId, input.taskSlug)

	if (isApplyPatchTool(input.hookInput.toolName)) {
		if (input.taskSlug === null) return keepToolResult
		const { executedInput } = input.hookInput
		const patch = [executedInput, input.workingDirectory, input.taskId, input.taskSlug] as const
		if (!doesPatchTouchTaskFiles(...patch)) return keepToolResult
		const editedPaths = getTaskArtifactPathsFromApplyPatch(...patch)
		const result = yield* Effect.tryPromise(() =>
			syncShellCreatedArtifacts({
				syncManager: input.syncManager,
				sessionId: input.sessionId,
				cwd: input.workingDirectory,
				taskId: input.taskId,
				taskSlug: input.taskSlug,
				editedPaths,
				movedPaths: getMovesFromApplyPatch(executedInput, input.workingDirectory),
			}),
		)
		yield* attachAllToTicket(input, result.synced)
		const context = formatFolderNotes(formatMultiSyncMessage('', result.synced), result).trim()
		if (context === '') return keepToolResult
		return yield* appendContextToToolResult({
			toolName: input.hookInput.toolName,
			result: input.hookInput.result,
			context,
		})
	}

	if (!isWriteTool(input.hookInput.toolName) && !isEditTool(input.hookInput.toolName)) return keepToolResult
	const fileInput = yield* decodeFileToolInput(input.hookInput)
	const filePath = fileInput.path
	if (!isArtifactPath(filePath, input.workingDirectory)) return keepToolResult
	const operation = getOperationType(input.hookInput.toolName)
	if (operation === undefined) return keepToolResult
	const resolvedPath = resolveToolPath(filePath, input.workingDirectory)
	const fileName = extractArtifactSubpath(resolvedPath, prefixes)
	if (fileName === null) return keepToolResult
	const sharedNote = yield* Effect.promise(() => handleSharedFile(fileName, 'write', input.syncManager))
	if (sharedNote !== undefined) {
		return yield* appendContextToToolResult({
			toolName: input.hookInput.toolName,
			result: input.hookInput.result,
			context: sharedNote,
		})
	}
	return yield* uploadArtifact({
		fileName,
		sessionId: input.sessionId,
		upload: () => syncFileAtPath(resolvedPath, operation, input.syncManager, input.sessionId, prefixes),
	}).pipe(
		Effect.tap((result) =>
			attachSynchronizedArtifactToTicket({
				taskId: input.taskId,
				ticketId: input.ticketId,
				ticketProvider: input.ticketProvider,
				result,
			}),
		),
		Effect.flatMap((result) =>
			appendContextToToolResult({
				toolName: input.hookInput.toolName,
				result: input.hookInput.result,
				context: formatSyncMessage(
					'',
					result.cloudUrl,
					result.designQuestionsResolved,
					result.documentType,
				).trim(),
			}),
		),
		Effect.catchTags({
			ArtifactFileMissingError: () => Effect.succeed(keepToolResult),
			ArtifactUploadError: (failure) => reportFailedUpload({ ...input, path: resolvedPath, failure }),
		}),
	)
})

/** Syncs what a command did in the task folder, and returns what the agent has to know about it. */
const synchronizeShellCreatedArtifact = Effect.fn('fold.artifacts.synchronize_shell')(function* (input: {
	readonly syncManager: ISyncManager
	readonly sessionId: string
	readonly workingDirectory: string
	readonly taskId: string
	readonly taskSlug: string | null
	readonly ticketId: string | null
	readonly ticketProvider: string | null
}) {
	const result = yield* Effect.tryPromise(() =>
		syncShellCreatedArtifacts({
			syncManager: input.syncManager,
			sessionId: input.sessionId,
			cwd: input.workingDirectory,
			taskId: input.taskId,
			taskSlug: input.taskSlug,
		}),
	)
	yield* attachAllToTicket(input, result.synced)
	// Uploaded files need no mention. The agent has to know what only this host has, and what moved or went away.
	return formatFolderNotes('', result).trim()
})

const synchronizeReadArtifact = Effect.fn('fold.artifacts.synchronize_read')(function* (input: {
	readonly hookInput: PostToolUseHookInput
	readonly syncManager: ISyncManager
	readonly sessionId: string
	readonly workingDirectory: string
	readonly taskId: string
	readonly taskSlug: string | null
}) {
	if (input.hookInput.isFailure || !isReadTool(input.hookInput.toolName)) return keepToolResult
	const fileInput = yield* Schema.decodeUnknownEffect(readToolContract.parameters)(input.hookInput.executedInput)
	const filePath = fileInput.path
	if (!isArtifactPath(filePath, input.workingDirectory)) return keepToolResult
	const resolvedPath = resolveToolPath(filePath, input.workingDirectory)
	const fileName = extractArtifactSubpath(
		resolvedPath,
		getArtifactSubpathPrefixes(input.workingDirectory, input.taskId, input.taskSlug),
	)
	if (fileName === null) return keepToolResult
	const sharedNote = yield* Effect.promise(() => handleSharedFile(fileName, 'read', input.syncManager))
	if (sharedNote !== undefined) {
		return yield* appendContextToToolResult({
			toolName: input.hookInput.toolName,
			result: input.hookInput.result,
			context: sharedNote,
		})
	}
	return yield* uploadArtifact({
		fileName,
		sessionId: input.sessionId,
		upload: () => syncFileOnRead(resolvedPath, fileName, input.syncManager, input.sessionId),
	}).pipe(
		Effect.flatMap((result) =>
			appendContextToToolResult({
				toolName: input.hookInput.toolName,
				result: input.hookInput.result,
				context: formatSyncMessage(
					'',
					result.cloudUrl,
					result.designQuestionsResolved,
					result.documentType,
				).trim(),
			}),
		),
		Effect.catchTags({
			ArtifactFileMissingError: () => Effect.succeed(keepToolResult),
			ArtifactUploadError: (failure) => reportFailedUpload({ ...input, path: resolvedPath, failure }),
		}),
	)
})

export const makeFoldWorkflowRoutingHook = Effect.fn('fold.hooks.make_workflow_routing')(function* (input: {
	readonly sessionId: string
	readonly workflowType: TaskWorkflowType | null
	readonly worktreeTiming: WorktreeTiming | null
	readonly isInWorktree: boolean
}) {
	return {
		name: 'humanlayer-workflow-routing',
		tools: [skillToolContract.name],
		handler: Effect.fn('fold.hooks.route_workflow')((hookInput) =>
			runProductHookBestEffort(
				{ sessionId: input.sessionId, hookName: 'humanlayer-workflow-routing' },
				Effect.gen(function* () {
					const skillInput = yield* Schema.decodeUnknownEffect(skillToolContract.parameters)(
						hookInput.executedInput,
					)
					const context = getWorkflowRoutingContext(
						input.workflowType,
						input.worktreeTiming,
						skillInput.name,
						input.isInWorktree,
					)
					return context === null
						? keepToolResult
						: yield* appendContextToToolResult({
								toolName: hookInput.toolName,
								result: hookInput.result,
								context,
							})
				}),
			),
		),
	} satisfies PostToolUseHook
})

export const makeFoldArtifactWriteSyncHook = Effect.fn('fold.hooks.make_artifact_write_sync')(function* (input: {
	readonly syncManager: ISyncManager
	readonly sessionId: string
	readonly workingDirectory: string
	readonly taskId: string
	readonly taskSlug: string | null
	readonly ticketId: string | null
	readonly ticketProvider: string | null
}) {
	const daemonApi = yield* DaemonApi
	return {
		name: 'humanlayer-artifact-write-sync',
		tools: ['write', 'edit', 'apply_patch'],
		handler: Effect.fn('fold.hooks.synchronize_written_artifact')((hookInput) =>
			runProductHookBestEffort(
				{ sessionId: input.sessionId, hookName: 'humanlayer-artifact-write-sync' },
				synchronizeWrittenArtifact({ ...input, hookInput }).pipe(
					Effect.flatMap((decision) => addTrashedNote({ ...input, hookInput, decision })),
					// eslint-disable-next-line anti-slop/no-reprovide-ambient-service -- Fold invokes this fixed post-tool hook without DaemonApi in its declared environment.
					Effect.provideService(DaemonApi, daemonApi),
				),
			),
		),
	} satisfies PostToolUseHook
})

export const makeFoldArtifactReadSyncHook = Effect.fn('fold.hooks.make_artifact_read_sync')(function* (input: {
	readonly syncManager: ISyncManager
	readonly sessionId: string
	readonly workingDirectory: string
	readonly taskId: string
	readonly taskSlug: string | null
}) {
	return {
		name: 'humanlayer-artifact-read-sync',
		tools: [readToolContract.name],
		handler: Effect.fn('fold.hooks.synchronize_read_artifact')((hookInput) =>
			runProductHookBestEffort(
				{ sessionId: input.sessionId, hookName: 'humanlayer-artifact-read-sync' },
				synchronizeReadArtifact({ ...input, hookInput }).pipe(
					Effect.flatMap((decision) => addTrashedNote({ ...input, hookInput, decision })),
				),
			),
		),
	} satisfies PostToolUseHook
})

/**
 * Syncs the task folder after each command of a shell tool. This wraps the tool itself, because no hook of
 * Fold runs after a command that failed or was interrupted.
 */
export const makeFoldShellSync = Effect.fn('fold.tools.make_shell_sync')(function* (input: {
	readonly syncManager: ISyncManager
	readonly sessionId: string
	readonly workingDirectory: string
	readonly taskId: string
	readonly taskSlug: string | null
	readonly ticketId: string | null
	readonly ticketProvider: string | null
}) {
	const daemonApi = yield* DaemonApi
	const hasText = Schema.is(Schema.Union([ToolResultText, ToolResultFailure]))
	const syncAndAddNotes = (result: unknown) =>
		runBestEffort(
			{ sessionId: input.sessionId, hookName: 'humanlayer-shell-sync' },
			'',
			synchronizeShellCreatedArtifact(input).pipe(
				// eslint-disable-next-line anti-slop/no-reprovide-ambient-service -- Fold runs this tool without DaemonApi in its declared environment.
				Effect.provideService(DaemonApi, daemonApi),
			),
		).pipe(
			Effect.map((notes) =>
				notes === '' || !hasText(result) ? result : { ...result, text: `${result.text}\n\n${notes}` },
			),
		)

	/* eslint-disable effecttsgo/any-unknown-in-error-context -- Fold declares the errors of every tool's handler as unknown. */
	return <R>(tool: FoldTool<R>): FoldTool<R> => {
		if (!isShellTool(tool.name)) return tool
		return {
			...tool,
			init: Effect.map(tool.init, (contribution) => ({
				...contribution,
				handler: (parameters) =>
					Effect.acquireUseRelease(
						Effect.tap(CurrentToolCall, ({ toolCallId }) =>
							Effect.sync(() => input.syncManager.commandStarted(toolCallId)),
						),
						() => contribution.handler(parameters),
						({ toolCallId }) => Effect.sync(() => input.syncManager.commandEnded(toolCallId)),
					).pipe(
						Effect.matchEffect({
							onSuccess: syncAndAddNotes,
							onFailure: (failure) => Effect.flatMap(syncAndAddNotes(failure), Effect.fail),
						}),
					),
			})),
		}
	}
	/* eslint-enable effecttsgo/any-unknown-in-error-context */
})

export const makeFoldCommitAttributionHook = Effect.fn('fold.hooks.make_commit_attribution')(function* (input: {
	readonly sessionId: string
	readonly workingDirectory: string
	readonly recordActivity?: typeof recordAttributedAgentActivity
}) {
	const recordActivity = input.recordActivity ?? recordAttributedAgentActivity
	return {
		name: 'humanlayer-commit-attribution',
		handler: Effect.fn('fold.hooks.record_commit_attribution')((hookInput) => {
			if (hookInput.isFailure) return Effect.succeed(keepToolResult)
			return runProductHookBestEffort(
				{ sessionId: input.sessionId, hookName: 'humanlayer-commit-attribution' },
				Effect.sync(() => {
					recordActivity({
						workingDirectory: input.workingDirectory,
						sessionId: input.sessionId,
						toolName: hookInput.toolName,
						toolInput: hookInput.executedInput,
					})
				}).pipe(Effect.as(keepToolResult)),
			)
		}),
	} satisfies PostToolUseHook
})

export const makeFoldTaskDiffCaptureHook = Effect.fn('fold.hooks.make_task_diff_capture')(function* (input: {
	readonly taskId: string
	readonly sessionId: string
}) {
	const taskDiffServiceRegistry = yield* TaskDiffServiceRegistry
	// Fold's PostToolUseHook contract requires a closed Effect; bind the daemon runtime
	// at this SDK adapter boundary, not in the task-diff operations themselves.
	const taskDiffContext = yield* Effect.context<GitCommandRunnerRequirements>()
	return {
		name: 'humanlayer-task-diff-capture',
		tools: ['write', 'edit', 'apply_patch', 'bash'],
		handler: Effect.fn('fold.hooks.schedule_task_diff_capture')((hookInput) => {
			if (hookInput.isFailure) return Effect.succeed(keepToolResult)
			return runProductHookBestEffort(
				{ sessionId: input.sessionId, hookName: 'humanlayer-task-diff-capture' },
				taskDiffServiceRegistry
					.requestCapture({ taskId: input.taskId, sessionId: input.sessionId })
					.pipe(Effect.as(keepToolResult), Effect.provide(taskDiffContext)),
			)
		}),
	} satisfies PostToolUseHook
})
