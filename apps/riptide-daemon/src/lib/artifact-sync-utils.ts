/**
 * Shared utilities for artifact sync hooks.
 *
 * "When you see code that can be grouped together, extract it into a method.
 *  When the same code structure appears in more than one place, extract it
 *  into a common module." — Martin Fowler
 *
 * This module provides:
 * - Tool name normalization (handles both Claude Code and CodeLayer naming)
 * - Operation type mapping (maps tool names to database operation types)
 * - Uploads after writes, reads and shell commands
 * - Output formatting for system reminders
 */

import { readFile, stat } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'

import { isTextFile, type TaskFile, type UploadResult } from '@humanlayer/session-sdk-artifacts'

import { artifactLinkLine, artifactSyncedNote, getArtifactCloudUrl } from '@/agents/claudecode/hooks/artifact-url'
import { Sentry } from '@/instrument'
import { getArtifactStoragePath, getArtifactSymlinkPath } from '@/lib/artifact-paths'
import { extractArtifactSubpath, getArtifactSubpathPrefixes } from '@/lib/artifact-subpath'
import { ARTIFACT_TRASH_DIRECTORY } from '@/lib/artifact-trash'
import { readFrontmatter, uploadFailureReason } from '@/lib/daemon-artifact-host'
import { sharedFolderNotes } from '@/lib/shared-folder-notes'
import type { ISyncManager } from '@/lib/sync-service'
import type { FolderChangesResult } from '@/lib/sync-service-types'
import { openFile, readFolder } from '@/lib/task-folder/files'
import type { TrashedFile } from '@/lib/task-folder/task-folder'
import type { UploadFailureNotices } from '@/lib/upload-failure-notices'
import logger from '@/logger'

// ─────────────────────────────────────────────────────────────────────────────
// Type definitions
// ─────────────────────────────────────────────────────────────────────────────

/** Database operation types - what gets stored in artifact_operations_log */
export type OperationType = 'Read' | 'Write' | 'Edit' | 'MultiEdit'

/** Result from syncing a single file */
export interface SyncResult {
	artifactId: string
	cloudUrl: string | undefined
	fileName: string
	designQuestionsResolved?: boolean
	documentType?: string
}

/** Document types that support design question resolution detection */
export type DesignDocumentType = 'design-discussion' | 'design-prd' | 'design-tdd'

/** Template paths for resolved design documents by type */
const RESOLVED_TEMPLATE_PATHS: Record<DesignDocumentType, string> = {
	'design-discussion': 'design_discussion_final_answer_resolved.md',
	'design-prd': 'prd_final_answer_resolved.md',
	'design-tdd': 'tdd_final_answer_resolved.md',
}

const INTERACTIVE_QUESTION_DOCUMENT_TYPES = new Set(['design-prd', 'design-tdd'])

function getResolvedTemplateInstruction(documentType?: string): string {
	const templatePath =
		documentType && documentType in RESOLVED_TEMPLATE_PATHS
			? RESOLVED_TEMPLATE_PATHS[documentType as DesignDocumentType]
			: RESOLVED_TEMPLATE_PATHS['design-discussion']
	return `No open design questions remain.
- If the user's latest request was to create this document or answer its remaining open questions, read the completion template at \`{SKILLBASE}/references/${templatePath}\` and follow it after completing that request.
- If the user requested an edit, correction, clarification, or further discussion of an existing document, respond to that request instead. Having zero open questions is not a reason to repeat the completion template.
- If you already gave the completion response in this conversation, do not repeat it unless the user asks for next steps.`
}

export function buildDesignResolvedTemplateContext(designQuestionsResolved?: boolean, documentType?: string): string {
	if (designQuestionsResolved !== true) return ''
	if (documentType && INTERACTIVE_QUESTION_DOCUMENT_TYPES.has(documentType)) return ''
	return `\n\n${getResolvedTemplateInstruction(documentType)}`
}

// ─────────────────────────────────────────────────────────────────────────────
// Tool name normalization
// "Replace Magic Literal with Symbolic Constant" + "Replace Conditional with Polymorphism"
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Normalize a tool name to lowercase with punctuation removed.
 * This allows matching tool names regardless of agent convention:
 * - Claude Code: Read, Write, Edit, MultiEdit, apply_patch
 * - CodeLayer: read, write, edit, multi_edit, apply_patch
 */
export function normalizeToolName(toolName: string): string {
	return toolName.toLowerCase().replace(/[^a-z0-9]/g, '')
}

/** Tool names that represent write operations */
const WRITE_TOOLS = new Set(['write'])

/** Tool names that represent read operations */
const READ_TOOLS = new Set(['read'])

/** Tool names that represent edit operations (including multi-edit and patches) */
const EDIT_TOOLS = new Set(['edit', 'multiedit', 'applypatch'])

/** Tool names that represent an arbitrary shell command. */
const SHELL_TOOLS = new Set(['bash', 'shell'])

/**
 * Check if a tool name represents a write operation.
 * Works for both Claude Code (Write) and CodeLayer (write).
 */
export function isWriteTool(toolName: string): boolean {
	return WRITE_TOOLS.has(normalizeToolName(toolName))
}

/**
 * Check if a tool name represents a read operation.
 * Works for both Claude Code (Read) and CodeLayer (read).
 */
export function isReadTool(toolName: string): boolean {
	return READ_TOOLS.has(normalizeToolName(toolName))
}

/**
 * Check if a tool name represents an edit operation (includes multi-edit and apply_patch).
 * Works for both Claude Code and CodeLayer conventions.
 */
export function isEditTool(toolName: string): boolean {
	return EDIT_TOOLS.has(normalizeToolName(toolName))
}

/**
 * Check if a tool name represents an apply_patch operation.
 */
export function isApplyPatchTool(toolName: string): boolean {
	return normalizeToolName(toolName) === 'applypatch'
}

/**
 * Check if a tool name represents a shell operation.
 * Shell hooks intentionally capture after read-only commands too; Git determines whether anything changed.
 */
export function isShellTool(toolName: string): boolean {
	return SHELL_TOOLS.has(normalizeToolName(toolName))
}

/**
 * Map a tool name to a database operation type.
 * Returns undefined if the tool is not a file operation.
 */
export function getOperationType(toolName: string): OperationType | undefined {
	const normalized = normalizeToolName(toolName)
	if (WRITE_TOOLS.has(normalized)) return 'Write'
	if (READ_TOOLS.has(normalized)) return 'Read'
	if (EDIT_TOOLS.has(normalized)) return 'Edit'
	return undefined
}

// ─────────────────────────────────────────────────────────────────────────────
// File utilities
// ─────────────────────────────────────────────────────────────────────────────

export function resolveToolPath(filePath: string, cwd: string): string {
	return isAbsolute(filePath) ? filePath : resolve(cwd, filePath)
}

/**
 * Extract file paths from apply_patch tool input.
 * Returns the paths exactly as they appear in the patch text.
 */
export function extractApplyPatchPaths(toolInput: unknown): string[] {
	if (typeof toolInput !== 'object' || toolInput === null) {
		return []
	}

	const input = toolInput as Record<string, unknown>
	const patchText = input.patch_text ?? input.patchText

	if (typeof patchText !== 'string') {
		return []
	}

	const paths: string[] = []
	let lastPathIndex = -1

	for (const line of patchText.split('\n')) {
		const actionMatch = line.match(/^\*\*\*\s+(?:Update|Add|Delete)\s+File:\s*(.+)$/)
		if (actionMatch?.[1]) {
			paths.push(actionMatch[1].trim())
			lastPathIndex = paths.length - 1
			continue
		}

		const moveMatch = line.match(/^\*\*\*\s+Move to:\s*(.+)$/)
		if (moveMatch?.[1]) {
			const nextPath = moveMatch[1].trim()
			if (lastPathIndex >= 0) {
				paths[lastPathIndex] = nextPath
			} else {
				paths.push(nextPath)
				lastPathIndex = paths.length - 1
			}
		}
	}

	return [...new Set(paths)]
}

/**
 * Extract the current task's artifact file paths referenced by apply_patch.
 * Only paths inside .humanlayer/tasks/<taskSlug>/, or the folder that this links to, are returned.
 */
export function getTaskArtifactPathsFromApplyPatch(
	toolInput: unknown,
	cwd: string,
	taskId: string,
	taskSlug: string,
): string[] {
	const taskFolders = [getArtifactSymlinkPath(cwd, taskSlug), getArtifactStoragePath(taskId)]

	return extractApplyPatchPaths(toolInput)
		.map((filePath) => resolveToolPath(filePath, cwd))
		.filter((filePath) => extractArtifactSubpath(filePath, taskFolders) !== null)
}

/** The files that a patch moves, which it can edit too. */
export function getMovesFromApplyPatch(toolInput: unknown, cwd: string): { from: string; to: string }[] {
	const { patch_text: patchText, patchText: otherPatchText } = (toolInput ?? {}) as Record<string, unknown>
	const text = patchText ?? otherPatchText
	if (typeof text !== 'string') return []
	const moves = text.matchAll(/^\*\*\*\s+Update\s+File:(.+)\n\*\*\*\s+Move to:(.+)$/gm)
	return [...moves].map(([, from = '', to = '']) => ({
		from: resolveToolPath(from.trim(), cwd),
		to: resolveToolPath(to.trim(), cwd),
	}))
}

/** Whether a patch writes, deletes or moves away any file in the task folder. */
export function doesPatchTouchTaskFiles(toolInput: unknown, cwd: string, taskId: string, taskSlug: string): boolean {
	if (getTaskArtifactPathsFromApplyPatch(toolInput, cwd, taskId, taskSlug).length > 0) return true
	const { patch_text: patchText, patchText: otherPatchText } = (toolInput ?? {}) as Record<string, unknown>
	const text = patchText ?? otherPatchText
	if (typeof text !== 'string') return false
	// A moved file counts by its new path, so look at the old ones too.
	const withoutMoves = text.replaceAll(/^\*\*\*\s+Move to:.*$/gm, '')
	return getTaskArtifactPathsFromApplyPatch({ patch_text: withoutMoves }, cwd, taskId, taskSlug).length > 0
}

// ─────────────────────────────────────────────────────────────────────────────
// Output formatting
// "Extract Method: consolidate duplicated formatting logic"
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Format a sync message that appends to the original tool output.
 * Uses system-reminder tag to provide context without disrupting the output.
 */
export function formatSyncMessage(
	originalOutput: string,
	cloudUrl: string | undefined,
	designQuestionsResolved?: boolean,
	documentType?: string,
): string {
	return `${originalOutput}\n\n<system-reminder>\n${artifactSyncedNote(cloudUrl)}${buildDesignResolvedTemplateContext(designQuestionsResolved, documentType)}\n</system-reminder>`
}

/** A file that didn't reach the cloud, and why. */
export interface UploadFailure {
	readonly fileName: string
	readonly reason: string
	/** Whether the next scan sends the file again, even if it doesn't change. */
	readonly willRetry: boolean
}

export function toUploadFailure(fileName: string, error: unknown): UploadFailure {
	return {
		fileName,
		reason: uploadFailureReason(error),
		willRetry: !(error instanceof UploadError) || error.willRetry,
	}
}

/** Tells the agent that only this host has a file. Otherwise it would report work the user can't see. */
export function uploadFailedNote(failures: ReadonlyArray<UploadFailure>): string {
	const files = failures.map(({ fileName, reason }) => `- ${fileName}: ${reason}`).join('\n')
	const refused = failures.filter((failure) => !failure.willRetry).map((failure) => failure.fileName)
	const next =
		refused.length === 0
			? 'HumanLayer tries again after your next shell command.'
			: refused.length === failures.length
				? "HumanLayer won't try again until the file changes."
				: `HumanLayer tries again after your next shell command, but sends ${refused.join(', ')} again only after a change.`
	return `Could not upload to the cloud:\n${files}\nEach file is unchanged on this host, but the user and other hosts can't see this version. ${next}`
}

export function formatUploadFailedMessage(originalOutput: string, failures: ReadonlyArray<UploadFailure>): string {
	if (failures.length === 0) return originalOutput
	return `${originalOutput}\n\n<system-reminder>\n${uploadFailedNote(failures)}\n</system-reminder>`
}

/**
 * Whether the agent of this session hasn't heard of this failure. A hook and the scan after the next
 * command both try a file that the cloud refused, and only one says so. A refusal is news for each
 * version of the file. A failure that the next scan tries again is news only with another reason, so
 * a file that a program keeps writing isn't mentioned after every command.
 */
export async function isNewUploadFailure(
	notices: UploadFailureNotices,
	path: string,
	{ fileName, reason, willRetry }: UploadFailure,
): Promise<boolean> {
	const version = willRetry ? '' : ((await openFile(path).catch(() => undefined))?.version ?? '')
	return notices.isNew(fileName, `${version}:${willRetry}:${reason}`)
}

/** The note about a file that a tool used and that didn't reach the cloud, unless the agent heard of this version already. */
export async function newUploadFailedNote(
	syncManager: Pick<ISyncManager, 'notices'>,
	path: string,
	fileName: string,
	error: unknown,
): Promise<string | undefined> {
	const failure = toUploadFailure(fileName, error)
	return (await isNewUploadFailure(syncManager.notices, path, failure)) ? uploadFailedNote([failure]) : undefined
}

/** Tells the agent where its edits are that a row from the cloud put in the trash. Without this, it would take them for done. */
export function trashedNotes(trashed: readonly TrashedFile[]): string[] {
	const notes: string[] = []
	const lines = (files: readonly TrashedFile[]) =>
		files.map(({ path, trashed }) => `${path} (your version is now ${trashed})`)
	const replaced = trashed.filter((file) => !file.isDeleted)
	if (replaced.length > 0) {
		notes.push(
			`${listChanges('These files changed in the cloud before their changes here were saved. HumanLayer put the newer version from the cloud in their place:', lines(replaced))}\nCopy what you still need from your version into the file.`,
		)
	}
	const deleted = trashed.filter((file) => file.isDeleted && file.trashed !== undefined)
	if (deleted.length > 0) {
		notes.push(
			`${listChanges('These files were deleted in the cloud before their changes here were saved:', lines(deleted))}\nMove your version back if the file should stay.`,
		)
	}
	const kept = trashed.filter((file) => file.trashed === undefined)
	if (kept.length > 0) {
		notes.push(
			`${listChanges(
				'These files were deleted in the cloud while they had changes here that the cloud did not have yet. HumanLayer kept them, and saving them again brings them back:',
				kept.map(({ path }) => path),
			)}\nDelete one if it should go.`,
		)
	}
	return notes
}

/** The notes about files in the trash, for a tool whose answer can take text. Each is given once. */
export function takeTrashedNote(syncManager: Pick<ISyncManager, 'takeTrashed'>): string | undefined {
	const notes = trashedNotes(syncManager.takeTrashed())
	return notes.length > 0 ? notes.join('\n\n') : undefined
}

const MAX_LISTED_CHANGES = 20

function listChanges(title: string, lines: readonly string[]): string {
	const listed = lines.slice(0, MAX_LISTED_CHANGES).map((line) => `- ${line}`)
	if (lines.length > listed.length) listed.push(`- and ${lines.length - listed.length} more`)
	return `${title}\n${listed.join('\n')}`
}

/** What an agent should know about a scan, besides the files it uploaded. */
export function folderNotes({
	changes,
	failed,
	sharedNotes,
	unreadable = [],
	unreadableShared = [],
	trashed = [],
}: Pick<
	ShellSyncResult,
	'changes' | 'failed' | 'sharedNotes' | 'unreadable' | 'unreadableShared' | 'trashed'
>): string[] {
	const { moved, deleted, failure } = changes
	const notes: string[] = [...trashedNotes(trashed), ...sharedNotes]
	const listMoves = (isNewVersion: boolean, title: string) => {
		const lines = moved.filter((move) => move.isNewVersion === isNewVersion)
		const isNow = isNewVersion ? 'is the new version of' : 'is now'
		if (lines.length > 0)
			notes.push(
				listChanges(
					title,
					lines.map(({ from, to }) => `${from} ${isNow} ${to}`),
				),
			)
	}
	listMoves(false, 'Moved in the cloud too, with their comments and history:')
	listMoves(
		true,
		'Moved onto files that were in the cloud already. Each of those now has the moved content as a new version, and keeps its own comments and earlier versions. The comments of the moved files did not come along:',
	)
	if (deleted.length > 0) {
		notes.push(
			`${listChanges('Deleted in the cloud too:', deleted)}\nTo bring one back, write it again at the same path.`,
		)
	}
	if (failure) {
		const next = failure.willRetry ? ' HumanLayer tries again after your next shell command.' : ''
		notes.push(
			`Could not move or delete files in the cloud: ${failure.reason}\nThe user and other hosts still see them where they were.${next}`,
		)
	}
	if (unreadable.length > 0) {
		notes.push(
			`${listChanges(
				'Could not read:',
				unreadable.map((name) => name || 'the task folder'),
			)}\nFiles you delete stay in the cloud while HumanLayer cannot tell whether they are in one of these. Everything else still syncs.`,
		)
	}
	if (unreadableShared.length > 0) {
		notes.push(
			`${listChanges('Could not read:', unreadableShared)}\nThese are in folders that other tasks share with this one, so HumanLayer cannot keep the files in them up to date. Everything else still syncs.`,
		)
	}
	if (failed.length > 0) notes.push(uploadFailedNote(failed))
	return notes
}

export function formatFolderNotes(originalOutput: string, result: Parameters<typeof folderNotes>[0]): string {
	const notes = folderNotes(result)
	if (notes.length === 0) return originalOutput
	return `${originalOutput}\n\n<system-reminder>\n${notes.join('\n\n')}\n</system-reminder>`
}

/** The file is gone, so there is nothing to upload. */
export function isFileMissing(error: unknown): boolean {
	return (error as NodeJS.ErrnoException | null)?.code === 'ENOENT'
}

/**
 * Format a sync message for multiple artifacts (e.g., after apply_patch).
 */
export function formatMultiSyncMessage(originalOutput: string, results: ReadonlyArray<SyncResult>): string {
	if (results.length === 0) return originalOutput
	if (results.length === 1) {
		const result = results[0]
		if (result === undefined) return originalOutput
		return formatSyncMessage(originalOutput, result.cloudUrl, result.designQuestionsResolved, result.documentType)
	}

	const links = results.map((r) => artifactLinkLine(r.fileName, r.cloudUrl)).join('\n')
	// Find the first resolved design document to get its type for template context
	const resolvedResult = results.find((result) => result.designQuestionsResolved === true)
	const designResolvedContext = resolvedResult
		? buildDesignResolvedTemplateContext(true, resolvedResult.documentType)
		: ''
	return `${originalOutput}\n\n<system-reminder>\nArtifacts synced to cloud:\n${links}${designResolvedContext}\n</system-reminder>`
}

// ─────────────────────────────────────────────────────────────────────────────
// Sync operations
// "Compose Method: methods should do one thing and do it well"
// ─────────────────────────────────────────────────────────────────────────────

/** A file that didn't reach the cloud. The file on disk is unchanged. */
export class UploadError extends Error {
	constructor(
		reason: string,
		/** False when the cloud refused the file, which only a change to the file can fix. */
		readonly willRetry: boolean,
	) {
		super(reason)
		this.name = 'UploadError'
	}
}

/** The hooks treat an upload like any other step that can fail, so a result without an artifact throws. */
async function toSyncResult(file: TaskFile, result: UploadResult): Promise<SyncResult> {
	switch (result.status) {
		case 'saved': {
			const { artifactId, designQuestionsResolved } = result
			return {
				artifactId,
				cloudUrl: getArtifactCloudUrl(artifactId),
				fileName: file.name,
				designQuestionsResolved,
				documentType: designQuestionsResolved ? await documentTypeOf(file.path) : undefined,
			}
		}
		case 'unchanged': {
			const { artifactId = '' } = result
			return { artifactId, cloudUrl: getArtifactCloudUrl(artifactId), fileName: file.name }
		}
		case 'missing':
			throw Object.assign(new Error(`No file at ${file.path}`), { code: 'ENOENT' })
		case 'refused':
		case 'failed':
			throw new UploadError(result.reason, result.status === 'failed')
	}
}

/** Sends a file that a tool just wrote, edited or read. */
export async function syncFileAtPath(
	filePath: string,
	operationType: OperationType,
	syncManager: ISyncManager,
	sessionId: string,
	artifactSubpathPrefixes: string[],
	operationContents: Record<string, unknown> = { file_path: filePath },
): Promise<SyncResult> {
	const fileName = extractArtifactSubpath(filePath, artifactSubpathPrefixes)
	if (!fileName) {
		throw new Error(`File path is not within an artifact directory: ${filePath}`)
	}
	const file = { name: fileName, path: filePath }
	const result = await toSyncResult(
		file,
		await syncManager.send(file, { type: operationType, contents: operationContents }),
	)
	logger.info({ sessionId, fileName, operationType, artifactId: result.artifactId }, 'Artifact synced')
	return result
}

async function documentTypeOf(filePath: string): Promise<string | undefined> {
	const content = await readFile(filePath, 'utf-8').catch(() => '')
	const { type } = readFrontmatter(content)
	return typeof type === 'string' ? type : undefined
}

/**
 * Upload a file that an agent read, unless the cloud already has its content. Returns the artifact
 * either way, so the hook can link to it.
 */
export async function syncFileOnRead(
	filePath: string,
	fileName: string,
	syncManager: ISyncManager,
	sessionId: string,
	operationContents: Record<string, unknown> = { file_path: filePath },
): Promise<SyncResult> {
	const file = { name: fileName, path: filePath }
	const upload = async () =>
		toSyncResult(file, await syncManager.send(file, { type: 'Read', contents: operationContents }))

	const saved = await syncManager.findSaved(fileName, filePath)
	if (!saved) return upload()

	logger.debug({ sessionId, fileName }, 'Artifact read sync skipped: the cloud has this content')
	const result = { artifactId: saved.artifactId, cloudUrl: getArtifactCloudUrl(saved.artifactId), fileName }
	if (!(await isCurrentDesignDiscussion(filePath, fileName, saved.hash, syncManager))) return result
	// Saving it again asks the API whether its questions are all answered.
	return upload().catch((error: unknown) => {
		logger.warn({ err: error, sessionId, fileName }, 'Could not check for open design questions')
		return result
	})
}

/** Saving an older copy again would undo the cloud's newer version, so that one doesn't count. */
async function isCurrentDesignDiscussion(
	filePath: string,
	fileName: string,
	savedHash: string,
	syncManager: ISyncManager,
): Promise<boolean> {
	if (!isTextFile(fileName)) return false
	const row = syncManager.getCollection()?.toArray.find((artifact) => artifact.file_name === fileName)
	if (row && row.content_hash !== savedHash) return false
	return (await documentTypeOf(filePath)) === 'design-discussion'
}

interface FilesInFolder {
	readonly files: string[]
	/** Folders that can't be read. */
	readonly unreadable: string[]
}

async function collectFilesRecursively(dir: string, results: FilesInFolder, isTaskRoot: boolean): Promise<void> {
	const entries = await readFolder(dir)
	if (!entries) results.unreadable.push(dir)
	for (const entry of entries ?? []) {
		const fullPath = join(dir, entry.name)
		if (entry.isDirectory()) {
			if (isTaskRoot && entry.name === ARTIFACT_TRASH_DIRECTORY) continue
			await collectFilesRecursively(fullPath, results, false)
		} else if (entry.isFile()) {
			results.files.push(fullPath)
		}
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// Shell-created artifact sync (bash/shell tools)
//
// The write/edit/read hooks only see files an agent touched through those tools.
// Files that arrive in the task directory via a shell command (cp, a screenshot
// tool, a script) carry no tool input naming them, so the shell hooks diff the
// task directory instead. Shared by the Claude, Codex, and Fold runtimes.
// ─────────────────────────────────────────────────────────────────────────────

interface TaskArtifactFile {
	fileName: string
	path: string
}

function taskArtifactRoots(cwd: string, taskId: string, taskSlug: string | null): string[] {
	const roots = [getArtifactStoragePath(taskId)]
	if (taskSlug) roots.unshift(getArtifactSymlinkPath(cwd, taskSlug))
	if (taskSlug) roots.push(resolve(cwd, 'rpi', 'tasks', taskSlug))
	return roots
}

async function listTaskArtifactFiles(
	roots: string[],
	subpathPrefixes: string[],
): Promise<{ files: TaskArtifactFile[]; unreadable: string[] }> {
	const byFileName = new Map<string, TaskArtifactFile>()
	const unreadable = new Set<string>()
	for (const root of roots) {
		const rootStat = await stat(root).catch(() => null)
		if (!rootStat?.isDirectory()) continue
		const found: FilesInFolder = { files: [], unreadable: [] }
		await collectFilesRecursively(root, found, true)
		for (const path of found.unreadable) unreadable.add(extractArtifactSubpath(path, subpathPrefixes) ?? '')
		for (const path of found.files) {
			const fileName = extractArtifactSubpath(path, subpathPrefixes)
			if (!fileName || byFileName.has(fileName)) continue
			byFileName.set(fileName, { fileName, path })
		}
	}
	return { files: [...byFileName.values()], unreadable: [...unreadable] }
}

export interface ShellSyncResult {
	readonly synced: SyncResult[]
	/** Only failures the agent hasn't heard about. */
	readonly failed: UploadFailure[]
	/** What was moved and deleted in the cloud, or why not if the agent hasn't heard about it. */
	readonly changes: Pick<FolderChangesResult, 'moved' | 'deleted' | 'failure'>
	/** What the agent should know about folders that other tasks share with this one. */
	readonly sharedNotes: readonly string[]
	/** Files and folders that can't be read, if the agent hasn't heard about them. */
	readonly unreadable?: readonly string[]
	/** The same for folders in shared folders. They hold up no moves or deletes, because nothing in them is this task's. */
	readonly unreadableShared?: readonly string[]
	/** The agent's edits that rows from the cloud put in the trash. */
	readonly trashed?: readonly TrashedFile[]
}

const NO_CHANGES: ShellSyncResult['changes'] = { moved: [], deleted: [] }

/** These stand for other things than files among the notices. No file can have such a name. */
const FOLDER_CHANGES = ''
const UNREADABLE = '/'

/** The agent waits for a scan, so one that keeps failing gives up after this long. */
const MAX_FAILING_SCAN_MS = 30_000

/**
 * Makes the cloud match the task directory after a command. It uploads files whose content the cloud
 * doesn't have, which includes files whose earlier upload failed, in this session or before a restart.
 * Then it moves and deletes what the agent moved and deleted.
 */
export async function syncShellCreatedArtifacts(params: {
	syncManager: ISyncManager
	sessionId: string
	cwd: string
	taskId: string
	taskSlug: string | null
	/** Files that a patch wrote. Like after any edit, they are sent even if the cloud has their content. */
	editedPaths?: readonly string[]
	/** Files that a patch moved. The artifact follows, even if the patch edited the file too. */
	movedPaths?: readonly { readonly from: string; readonly to: string }[]
	signal?: AbortSignal
	maxFailingMs?: number
}): Promise<ShellSyncResult> {
	const { syncManager, sessionId, cwd, taskId, taskSlug, signal, editedPaths = [] } = params
	const { notices } = syncManager
	const { maxFailingMs = MAX_FAILING_SCAN_MS, movedPaths = [] } = params
	const subpathPrefixes = getArtifactSubpathPrefixes(cwd, taskId, taskSlug)
	const listFiles = () => listTaskArtifactFiles(taskArtifactRoots(cwd, taskId, taskSlug), subpathPrefixes)
	const listNames = async () => {
		const { files, unreadable } = await listFiles()
		return { names: new Set(files.map((file) => file.fileName)), unreadable }
	}
	const namedMoves = movedPaths.flatMap((move) => {
		const from = extractArtifactSubpath(move.from, subpathPrefixes)
		const to = extractArtifactSubpath(move.to, subpathPrefixes)
		return from && to && from !== to ? [{ from, to }] : []
	})

	return syncManager.scan(async () => {
		const synced: SyncResult[] = []
		const failed: UploadFailure[] = []
		if (signal?.aborted) return { synced, failed, changes: NO_CHANGES, sharedNotes: [] }

		// First of all, because a file that was moved into a shared folder isn't deleted, but goes back.
		const shared = await syncManager.restoreSharedFolders(listNames)
		const localOnly = shared.localOnly.filter(({ path, version }) => notices.isNew(path, version))
		const sharedNotes = sharedFolderNotes({ ...shared, localOnly }, syncManager)

		// Before any upload, because a moved file that is uploaded first becomes a new artifact.
		const found = await syncManager.compareFolder(listNames, namedMoves)
		const files = new Map<string, TaskArtifactFile>()
		for (const path of editedPaths) {
			const fileName = extractArtifactSubpath(path, subpathPrefixes)
			if (fileName && !syncManager.isInSharedFolder(fileName)) files.set(fileName, { fileName, path })
		}
		const editedNames = new Set(files.keys())
		const inFolder = await listFiles()
		const notReadShared = inFolder.unreadable.filter((name) => syncManager.isInSharedFolder(name))
		const notRead = found?.unreadable ?? inFolder.unreadable.filter((name) => !notReadShared.includes(name))
		const allNotRead = [...notRead, ...notReadShared]
		const isNews = notices.isNew(UNREADABLE, allNotRead.join('\n')) && allNotRead.length > 0
		const unreadable = isNews && notRead.length > 0 ? notRead : undefined
		const unreadableShared = isNews && notReadShared.length > 0 ? notReadShared : undefined
		const listed = inFolder.files.filter(({ fileName }) => !syncManager.isInSharedFolder(fileName))
		// Files that failed before go last, so they can't use up the time of the others.
		listed.sort((a, b) => Number(notices.has(a.fileName)) - Number(notices.has(b.fileName)))
		for (const { fileName: listedName, path } of listed) {
			const fileName = found?.recordedNames.get(listedName) ?? listedName
			if (!files.has(fileName)) files.set(fileName, { fileName, path })
		}

		const start = Date.now()
		// A file that nobody saves can be one of this task's, edited and then moved into a shared folder.
		const failedUploads = new Set(shared.localOnly.map(({ path }) => path))
		let isGivingUp = false
		const upload = async ({ fileName, path }: TaskArtifactFile): Promise<void> => {
			try {
				if (isGivingUp) {
					if (await syncManager.findSaved(fileName, path)) return
					throw new UploadError('not tried yet, because other uploads keep failing', true)
				}
				const file = { name: fileName, path }
				const result = await syncManager.send(
					file,
					editedNames.has(fileName) ? { type: 'Edit', contents: { file_path: path } } : undefined,
				)
				if (result.status !== 'unchanged') synced.push(await toSyncResult(file, result))
			} catch (error) {
				if (isFileMissing(error)) return
				failedUploads.add(fileName)
				const failure = toUploadFailure(fileName, error)
				isGivingUp ||= failure.willRetry && Date.now() - start > maxFailingMs
				if (!(await isNewUploadFailure(notices, path, failure))) return
				logger.warn({ err: error, sessionId, filePath: path }, 'Failed to sync an artifact after a command')
				Sentry.captureException(error, { tags: { session_id: sessionId }, extra: { filePath: path } })
				failed.push(failure)
			}
		}
		const uploadAll = async (wanted: (fileName: string) => boolean): Promise<void> => {
			for (const file of files.values()) {
				if (signal?.aborted) return
				if (wanted(file.fileName)) await upload(file)
			}
		}

		const movedTo = new Set(found?.diff.moves.map((move) => move.to))
		await uploadAll((fileName) => !movedTo.has(fileName))
		// A scan that was stopped tells nobody, so the next one tells about these.
		const notes = () => ({
			unreadable,
			unreadableShared,
			trashed: signal?.aborted ? [] : syncManager.takeTrashed(),
		})
		if (!found || signal?.aborted || isGivingUp)
			return { synced, failed, changes: NO_CHANGES, sharedNotes, ...notes() }

		const { postponed, failure, moved, deleted } = await syncManager.applyFolderChanges(found, {
			listNames,
			failedUploads,
			signal,
		})
		// A moved file can have something to upload too: an edit, or all of it if the server skipped its move.
		await uploadAll((fileName) => movedTo.has(fileName) && !postponed.includes(fileName))
		// A program can write a file again while the cloud deletes it. Saving it restores the artifact.
		const now = deleted.length > 0 ? (await listFiles()).files : []
		const cameBack = now.filter(({ fileName }) => deleted.includes(fileName))
		for (const file of cameBack) await upload(file)
		const isNewFailure = failure !== undefined && notices.isNew(FOLDER_CHANGES, failure.reason)
		const changes = {
			moved,
			deleted: deleted.filter((path) => !cameBack.some(({ fileName }) => fileName === path)),
			failure: isNewFailure ? failure : undefined,
		}
		return { synced, failed, changes, sharedNotes, ...notes() }
	})
}

// ─────────────────────────────────────────────────────────────────────────────
// Re-exports from the SDK
// ─────────────────────────────────────────────────────────────────────────────

export { isTextFile }
