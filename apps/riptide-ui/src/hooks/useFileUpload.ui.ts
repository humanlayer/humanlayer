import type { Editor } from '@tiptap/core'
import { Data, Effect } from 'effect'
import { toast } from 'sonner'

import { readApi } from '@/effect-ui/query.ui'
import { getResponseEditorContentPort, insertIntoCurrentResponseEditor } from '@/hooks/use-response-editor-content-port'
import { logger } from '@/lib/logger'
import { createUniqueUploadFileNames } from '@/lib/unique-upload-file-names'
import type { RiptideApiClient } from '@/orpc/client'

export const MAX_UPLOAD_SIZE_BYTES = 50 * 1024 * 1024 // 50 MB
export const TEXT_EXTENSIONS = /\.(md|mdx|txt)$/i

async function computeSha256(file: File): Promise<string> {
	const buffer = await file.arrayBuffer()
	const hashBuffer = await crypto.subtle.digest('SHA-256', buffer)
	const hashArray = Array.from(new Uint8Array(hashBuffer))
	return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('')
}

export interface UseFileUploadOptions {
	taskId: string
	taskSlug: string
	/**
	 * TipTap editor ref for the desktop composer. When provided, the uploaded
	 * file's mention is inserted inline into the editor. Optional so surfaces
	 * without a TipTap editor (e.g. the mobile composer, which uses a plain
	 * textarea) can reuse the exact same upload path.
	 */
	editorRef?: { current: { editor: Editor | null } | null }
	/**
	 * Called after a successful upload with the file-mention id and the file.
	 * Used by surfaces without a TipTap editor to track the attachment (e.g. the
	 * mobile composer renders it as a removable chip and appends the mention id
	 * to the outgoing message text). The mention id format is identical to what
	 * the editor inserts, so the daemon receives the same reference either way.
	 */
	onUploaded?: (params: { mentionId: string; file: File }) => void
}

export interface CompletedAttachment {
	mentionId: string
	fileName: string
}

/** The upload may outlive its component. Completion returns a candidate when
 * its insertion lease has expired; explicit insertion resolves a new target. */
export function captureAttachmentInsertion(editorRef: UseFileUploadOptions['editorRef']) {
	const editor = editorRef?.current?.editor
	const insertIfCurrent = getResponseEditorContentPort(editor)?.captureInsertion()
	return (candidate: CompletedAttachment) => {
		const content = attachmentContent(candidate)
		if (insertIfCurrent) return insertIfCurrent(content)
		if (!editor || editorRef?.current?.editor !== editor || editor.isDestroyed || !editor.isEditable) return false
		return editor.chain().focus().insertContent(content).run()
	}
}

function attachmentContent(candidate: CompletedAttachment) {
	return [
		{
			type: 'file-mention',
			attrs: { id: candidate.mentionId, label: candidate.fileName, isDirectory: false, isArtifact: true },
		},
		{ type: 'text', text: ' ' },
	]
}

export function insertCompletedAttachment(candidate: CompletedAttachment) {
	return insertIntoCurrentResponseEditor(attachmentContent(candidate))
}

/** Sends one file to the task: text files through the postgres artifact pipeline, the rest to S3 and then a row. */
export async function uploadFileToTask(client: RiptideApiClient, taskId: string, uploadedFile: File): Promise<void> {
	if (TEXT_EXTENSIONS.test(uploadedFile.name)) {
		// Route text files through the postgres artifact pipeline instead of S3
		const text = await uploadedFile.text()
		await client.uploads.upsertText({
			taskId,
			fileName: uploadedFile.name,
			content: text,
		})
	} else {
		const contentHash = await computeSha256(uploadedFile)

		// Step 1: Get presigned URL (no DB write)
		const { uploadUrl } = await client.uploads.getPresignedUrl({
			taskId,
			fileName: uploadedFile.name,
			contentType: uploadedFile.type || 'application/octet-stream',
		})

		// Step 2: Upload directly to S3
		const response = await fetch(uploadUrl, {
			method: 'PUT',
			body: uploadedFile,
			headers: {
				'Content-Type': uploadedFile.type || 'application/octet-stream',
			},
		})

		if (!response.ok) {
			throw new Error(`S3 upload failed: ${response.status} ${response.statusText}`)
		}

		// Step 3: Create artifact row (S3 object already exists)
		await client.uploads.create({
			taskId,
			fileName: uploadedFile.name,
			contentType: uploadedFile.type || 'application/octet-stream',
			contentHash,
			fileSizeBytes: uploadedFile.size,
		})
	}
}

// `useFileUpload({ taskId, taskSlug, editorRef, onUploaded })`, as pure planning plus one Command per file. The
// Model holds what the hook's state and ref held:
//   - the pending count: add one when `uploadDecision(...)` is `'upload'` for a file you start, take one away when
//     its result is `Uploaded`, `AwaitingInsertion` or `Failed` (`isAtLeastOneArtifactUploading` is `count > 0`);
//   - the reserved file names of the task (`reservedFileNames`, below), kept per task id.
// The task's artifacts for planning are `taskArtifactsStream(taskId)` (from `./live-queries/useTaskArtifacts.ui`).
// `editorRef` is the hook's own ref object: carry it as `opaque<UseFileUploadOptions['editorRef']>()`.
// `captureAttachmentInsertion` and `insertCompletedAttachment` are below.

interface UploadTarget {
	readonly taskId: string
	readonly taskSlug: string
	readonly editorRef?: UseFileUploadOptions['editorRef']
	readonly file: File
}

export type UploadDecision = 'skipped' | 'too-large' | 'upload'

// What `uploadFile` does before it touches the network. Editor-based callers wait for the editor to be ready.
export const uploadDecision = ({ taskId, taskSlug, editorRef, file }: UploadTarget): UploadDecision => {
	const editor = editorRef?.current?.editor ?? null
	if (!taskId || !taskSlug) {
		return 'skipped'
	}
	if (editorRef && !editor) {
		return 'skipped'
	}
	return file.size > MAX_UPLOAD_SIZE_BYTES ? 'too-large' : 'upload'
}

export interface PlannedUpload {
	readonly file: File
	readonly fileName: string
}

// `uploadFiles(files)`: gives each file a name that is free among the task's artifacts and the names already
// reserved, and reserves it. Run `uploadFile` for each `uploads` entry and keep `reservedFileNames` for the task.
export const planFileUploads = (input: {
	readonly files: ReadonlyArray<File>
	readonly artifactFileNames: ReadonlyArray<string>
	readonly reservedFileNames: ReadonlyArray<string>
}): { readonly uploads: ReadonlyArray<PlannedUpload>; readonly reservedFileNames: ReadonlyArray<string> } => {
	const reserved = new Set(input.reservedFileNames)
	const uniqueFileNames = createUniqueUploadFileNames(
		input.files.map((file) => file.name),
		[...input.artifactFileNames, ...reserved],
	)
	const uploads: PlannedUpload[] = []
	for (const [index, file] of input.files.entries()) {
		const fileName = uniqueFileNames[index]
		if (fileName === undefined) {
			continue
		}
		reserved.add(fileName)
		uploads.push({ file, fileName })
	}
	return { uploads, reservedFileNames: [...reserved] }
}

export type UploadOutcome = Data.TaggedEnum<{
	Skipped: {}
	TooLarge: {}
	// Done: call `onUploaded` with these.
	Uploaded: { readonly mentionId: string; readonly file: File }
	// Uploaded, but no editor could take the mention: a toast offers to insert it.
	AwaitingInsertion: {}
	Failed: {}
}>
export const UploadOutcome = Data.taggedEnum<UploadOutcome>()

class UploadStepFailed extends Data.TaggedError('UploadStepFailed')<{ readonly cause: unknown }> {}

const offerAttachmentInsertion = (candidate: { mentionId: string; fileName: string }) => {
	toast.success(`Uploaded ${candidate.fileName} — ready to insert`, {
		duration: Infinity,
		action: {
			label: 'Insert attachment',
			onClick: (event) => {
				if (!insertCompletedAttachment(candidate)) {
					event.preventDefault()
					toast.error('Open an editable response before inserting this attachment')
				}
			},
		},
	})
}

// The hook's `uploadFile(file, fileName)`, for a Command body. It never fails: a failure is toasted and logged, and
// comes back as `Failed`.
export const uploadFile = (input: UploadTarget & { readonly fileName: string }): Effect.Effect<UploadOutcome> =>
	Effect.suspend(() => {
		const { taskId, taskSlug, editorRef, file, fileName } = input
		const editor = editorRef?.current?.editor ?? null
		const insertIfCurrent = captureAttachmentInsertion(editorRef)
		const decision = uploadDecision(input)
		if (decision === 'skipped') {
			return Effect.succeed<UploadOutcome>(UploadOutcome.Skipped())
		}
		const uploadedFile =
			fileName === file.name
				? file
				: new File([file], fileName, { type: file.type, lastModified: file.lastModified })
		if (decision === 'too-large') {
			return Effect.sync((): UploadOutcome => {
				toast.error(
					`File too large: ${(uploadedFile.size / 1024 / 1024).toFixed(1)} MB exceeds ${MAX_UPLOAD_SIZE_BYTES / 1024 / 1024} MB limit`,
				)
				return UploadOutcome.TooLarge()
			})
		}
		return Effect.tryPromise({
			try: () => uploadFileToTask(readApi().client, taskId, uploadedFile),
			catch: (cause) => new UploadStepFailed({ cause }),
		}).pipe(
			Effect.andThen(
				Effect.try({
					try: (): UploadOutcome => {
						const mentionId = `@.humanlayer/tasks/${taskSlug}/${uploadedFile.name}`
						// Insert file-mention badge into editor (desktop composer)
						if (editor) {
							const candidate = { mentionId, fileName: uploadedFile.name }
							if (!insertIfCurrent(candidate)) {
								offerAttachmentInsertion(candidate)
								return UploadOutcome.AwaitingInsertion()
							}
						}
						toast.success(`Uploaded ${uploadedFile.name}`)
						return UploadOutcome.Uploaded({ mentionId, file: uploadedFile })
					},
					catch: (cause) => new UploadStepFailed({ cause }),
				}),
			),
			Effect.catch((error) =>
				Effect.sync((): UploadOutcome => {
					toast.error(`Failed to upload ${uploadedFile.name}`)
					logger.error('File upload error:', error.cause)
					return UploadOutcome.Failed()
				}),
			),
		)
	})
