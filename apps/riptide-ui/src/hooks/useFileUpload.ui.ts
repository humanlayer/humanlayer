import { Data, Effect } from 'effect'
import { toast } from 'sonner'

import { readApi } from '@/effect-ui/query.ui'
import { logger } from '@/lib/logger'
import { createUniqueUploadFileNames } from '@/lib/unique-upload-file-names'

import {
	captureAttachmentInsertion,
	insertCompletedAttachment,
	MAX_UPLOAD_SIZE_BYTES,
	uploadFileToTask,
	type UseFileUploadOptions,
} from './useFileUpload'

// `useFileUpload({ taskId, taskSlug, editorRef, onUploaded })`, as pure planning plus one Command per file. The
// Model holds what the hook's state and ref held:
//   - the pending count: add one when `uploadDecision(...)` is `'upload'` for a file you start, take one away when
//     its result is `Uploaded`, `AwaitingInsertion` or `Failed` (`isAtLeastOneArtifactUploading` is `count > 0`);
//   - the reserved file names of the task (`reservedFileNames`, below), kept per task id.
// The task's artifacts for planning are `taskArtifactsStream(taskId)` (from `./live-queries/useTaskArtifacts.ui`).
// `editorRef` is the hook's own ref object: carry it as `opaque<UseFileUploadOptions['editorRef']>()`.
// `captureAttachmentInsertion` and `insertCompletedAttachment` stay the hook file's.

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
