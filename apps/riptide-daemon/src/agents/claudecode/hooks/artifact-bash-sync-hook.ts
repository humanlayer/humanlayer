import type { CanUseTool, HookCallback, HookInput, HookJSONOutput } from '@anthropic-ai/claude-agent-sdk'

import { Sentry } from '@/instrument'
import { folderNotes, syncShellCreatedArtifacts } from '@/lib/artifact-sync-utils'
import type { ISyncManager } from '@/lib/sync-service'
import logger from '@/logger'

import { artifactLinkLine, getArtifactCloudUrl } from './artifact-url'

export interface ArtifactBashSyncHookDeps {
	getArtifactCloudUrl?: (artifactId: string) => string | undefined
}

/**
 * The start of a command (PreToolUse) comes before the user is asked to approve it, and an answer can take
 * hours. Nothing runs in that time, and no hook says that a command was refused.
 */
export function pauseWhileAsking(
	syncManager: Pick<ISyncManager, 'commandStarted' | 'commandEnded'>,
	ask: CanUseTool,
): CanUseTool {
	return async (toolName, toolInput, options) => {
		if (toolName !== 'Bash') return ask(toolName, toolInput, options)
		syncManager.commandEnded(options.toolUseID)
		const answer = await ask(toolName, toolInput, options)
		if (answer?.behavior === 'allow') syncManager.commandStarted(options.toolUseID)
		return answer
	}
}

// Files that land in the task directory via Bash (cp, screenshots, scripts)
// have no tool input naming them, so this hook diffs the directory instead.
// It also hears when a command starts, because other sessions share the directory.
export function createArtifactBashSyncHook(
	syncManager: ISyncManager,
	sessionId: string,
	cwd: string,
	taskId: string,
	taskSlug: string | null,
	deps: ArtifactBashSyncHookDeps = {},
): HookCallback {
	const getArtifactCloudUrlFn = deps.getArtifactCloudUrl ?? getArtifactCloudUrl

	return async (
		input: HookInput,
		_toolUseID: string | undefined,
		options: { signal: AbortSignal },
	): Promise<HookJSONOutput> => {
		if (input.hook_event_name === 'PreToolUse') syncManager.commandStarted(input.tool_use_id)
		if (input.hook_event_name === 'Stop') syncManager.allCommandsEnded()
		if (input.hook_event_name === 'PostToolBatch') {
			// Another hook or a deny rule can refuse a command after it "started", and only this event names it
			// then. Scans that ran beside it held back their moves and deletes, so look again.
			const refused = input.tool_calls.filter((call) => syncManager.commandEnded(call.tool_use_id))
			if (refused.length === 0) return { continue: true }
		} else if (input.hook_event_name === 'PostToolUse' || input.hook_event_name === 'PostToolUseFailure') {
			// A command that failed may have changed files too.
			syncManager.commandEnded(input.tool_use_id)
		} else {
			return { continue: true }
		}
		if (options.signal.aborted) return { continue: true }

		try {
			const result = await syncShellCreatedArtifacts({
				syncManager,
				sessionId,
				cwd,
				taskId,
				taskSlug,
				signal: options.signal,
			})
			const { synced } = result
			const notes: string[] = []
			if (synced.length > 0) {
				logger.info(
					{ sessionId, taskId, fileNames: synced.map((result) => result.fileName) },
					'Artifacts created by Bash synced to cloud',
				)
				const links = synced.map((result) =>
					artifactLinkLine(result.fileName, getArtifactCloudUrlFn(result.artifactId)),
				)
				notes.push(`Artifacts synced to cloud:\n${links.join('\n')}`)
			}
			notes.push(...folderNotes(result))
			if (notes.length === 0) return { continue: true }

			return {
				continue: true,
				hookSpecificOutput: {
					hookEventName: input.hook_event_name,
					additionalContext: notes.join('\n\n'),
				},
			}
		} catch (error) {
			logger.error({ err: error, sessionId, taskId }, 'Artifact directory scan after Bash failed')
			Sentry.captureException(error, { tags: { session_id: sessionId } })
			return { continue: true }
		}
	}
}
