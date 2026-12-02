import { Command, Component, Mount } from '@effect/ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { heldStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import { uuidv7 } from 'uuidv7'

import { readApi } from '@/effect-ui/query.ui'
import { type AttachmentMetadata, attachmentPath, fileMetadata, MAX_FILE_SIZE } from '@/minimalist/lib/attachments'

export type Attachment = {
	id: string
	file: File
	status: 'uploading' | 'ready' | 'failed'
	metadata?: AttachmentMetadata
	/** A local object URL for images, so the chip shows the picture before it uploads. */
	preview?: string
}

// `useAttachments(taskId, existing)` is a list in the consumer's Model plus these Commands. The consumer owns:
//   model:   { files: ReadonlyArray<Attachment> }, started at `[]`    (Schema: `AttachmentList`)
//   add:     ($, { files }) => $.run(PrepareAttachments.make({ files, count: $.model.files.length }).pipe(Command.map(PreparedAttachments)))
//   prepared:($, { entries, toasts }) => toasts.forEach(toast via `$.send(UiProvider, ShowedToast)`);
//            $.evolve({ files: (files) => [...files, ...entries] }).run(...entries.map(uploadCommand))
//            with `uploadCommand = (entry) => UploadAttachment.make({ id, file, taskId, existing }).pipe(Command.map(FinishedUpload))`
//   finished:($, { result }) => $.evolve({ files: (files) => settleAttachment(files, result) }); a failure toasts
//            `attachmentUploadFailedMessage(result.name)`
//   retry:   `canRetryAttachment(entry)` then `markAttachmentUploading(files, id)` and the same upload Command
//   remove:  `$.run(Command.interrupt(UploadAttachment, { id }))`, `removeAttachment(files, id)`, `RevokePreviews.make({ urls })`
//   clear:   `[]` and `RevokePreviews.make({ urls: previewsOf(files) })`; running uploads settle into nothing
//   blocked/metadata: `attachmentsBlocked(files)` and `attachmentsMetadata(files)`.
// With no `taskId` the hook did nothing: skip `add` and the upload then. Draw `releasePreviewsOnLeave(files)` as a mount
// on any element that lives as long as the consumer: it aborts nothing (a leaving instance interrupts its uploads) and
// revokes the previews on unmount.
export const AttachmentList = Schema.Array(opaque<Attachment>())

export const MAX_ATTACHMENTS = 50

export const attachmentLimitMessage = 'Attach up to 50 files at a time. Remove a file before adding more.'

export const attachmentTooLargeMessage = (name: string) => `${name} exceeds 50 MB. Choose a smaller file.`

export const attachmentUploadFailedMessage = (name: string) =>
	`Could not upload ${name}. Retry the upload or remove the file before sending.`

export type UploadResult =
	| { readonly id: string; readonly status: 'ready'; readonly metadata: NonNullable<Attachment['metadata']> }
	| { readonly id: string; readonly status: 'failed' }

export interface PreparedAttachments {
	readonly entries: ReadonlyArray<Attachment>
	readonly toasts: ReadonlyArray<string>
}

// `add` before the upload: the limit and size checks and the image previews. It keeps no list of previews: each entry
// carries its own, and `revokeAttachmentPreviews` releases them.
export const PrepareAttachments = Command.make(
	'app/minimalist/PrepareAttachments',
	{ args: { files: opaque<ReadonlyArray<File>>(), count: Schema.Number } },
	({ files, count }) =>
		Effect.sync((): PreparedAttachments => {
			if (count + files.length > MAX_ATTACHMENTS) {
				return { entries: [], toasts: [attachmentLimitMessage] }
			}
			const toasts: string[] = []
			const entries = files
				.filter((file) => {
					if (file.size <= MAX_FILE_SIZE) {
						return true
					}
					toasts.push(attachmentTooLargeMessage(file.name))
					return false
				})
				.map((file): Attachment => {
					const id = uuidv7()
					if (!file.type.startsWith('image/')) {
						return { id, file, status: 'uploading' }
					}
					return { id, file, status: 'uploading', preview: URL.createObjectURL(file) }
				})
			return { entries, toasts }
		}),
)

// One upload, as the hook's `upload`: the file's metadata, then a text file of an existing task upserted, or a presigned
// PUT and, for an existing task, the upload record. A removed attachment, or a leaving consumer, interrupts it
// (`Command.interrupt(UploadAttachment, { id })`), which aborts the request and delivers nothing, as the abort did.
export const UploadAttachment = Command.make(
	'app/minimalist/UploadAttachment',
	{
		args: { id: Schema.String, file: opaque<File>(), taskId: Schema.String, existing: Schema.Boolean },
		group: ['id'],
	},
	({ id, file, taskId, existing }) =>
		Effect.tryPromise({
			try: async (signal): Promise<UploadResult> => {
				const api = readApi().client
				const metadata = await fileMetadata(file, attachmentPath(file.name, id))
				if (existing && /\.(md|mdx|txt)$/i.test(file.name)) {
					await api.uploads.upsertText({ taskId, fileName: metadata.fileName, content: await file.text() })
				} else {
					const { uploadUrl } = await api.uploads.v2.getPresignedUrl({
						taskId,
						fileName: metadata.fileName,
						contentType: metadata.contentType,
					})
					const response = await fetch(uploadUrl, {
						method: 'PUT',
						body: file,
						headers: { 'Content-Type': metadata.contentType },
						signal,
					})
					if (!response.ok) {
						throw new Error(`Upload failed: ${response.status}`)
					}
					if (existing) {
						await api.uploads.create({ taskId, ...metadata })
					}
				}
				return { id, status: 'ready', metadata }
			},
			catch: () => 'failed' as const,
		}).pipe(Effect.catch(() => Effect.succeed<UploadResult>({ id, status: 'failed' }))),
)

export const revokeAttachmentPreviews = (urls: ReadonlyArray<string>) => {
	for (const url of urls) {
		URL.revokeObjectURL(url)
	}
}

export const previewsOf = (files: ReadonlyArray<Attachment>): ReadonlyArray<string> =>
	files.flatMap((file) => (file.preview === undefined ? [] : [file.preview]))

// `release(id)` and `clear` of the hook: revoke object URLs. Pass `previewsOf(removed)`.
export const RevokePreviews = Command.make(
	'app/minimalist/RevokePreviews',
	{ args: { urls: Schema.Array(Schema.String) } },
	({ urls }) => Effect.sync(() => revokeAttachmentPreviews(urls)).pipe(Effect.as(Component.noop)),
)

// `useMountEffect(() => () => ...)` of the hook: on unmount, revoke every preview still held. Uploads need no abort here:
// a leaving instance interrupts its Commands.
//   element.onMount(ReleasePreviewsOnLeave({ urls: previewsOf(model.files) }))
export const ReleasePreviewsOnLeave = Mount.makeStream(
	'app/minimalist/ReleasePreviewsOnLeave',
	{ args: { urls: Schema.Array(Schema.String) } },
	(_node, args, changes) =>
		Stream.unwrap(
			Effect.sync(() => {
				let latest = args.urls
				return Stream.merge(
					changes.pipe(
						Stream.tap((next) =>
							Effect.sync(() => {
								latest = next.urls
							}),
						),
						Stream.drain,
					),
					heldStream({ hold: () => () => revokeAttachmentPreviews(latest) }),
				)
			}),
		),
)

export const markAttachmentUploading = (files: ReadonlyArray<Attachment>, id: string): ReadonlyArray<Attachment> =>
	files.map((file) => (file.id === id ? { ...file, status: 'uploading' } : file))

export const settleAttachment = (files: ReadonlyArray<Attachment>, result: UploadResult): ReadonlyArray<Attachment> =>
	files.map((file) => {
		if (file.id !== result.id) {
			return file
		}
		return result.status === 'ready'
			? { ...file, status: 'ready', metadata: result.metadata }
			: { ...file, status: 'failed' }
	})

// `retry(entry)`: an attachment whose request is not running.
export const canRetryAttachment = (entry: Attachment): boolean => entry.status !== 'uploading'

export const removeAttachment = (files: ReadonlyArray<Attachment>, id: string): ReadonlyArray<Attachment> =>
	files.filter((file) => file.id !== id)

export const attachmentsBlocked = (files: ReadonlyArray<Attachment>): boolean =>
	files.some((file) => file.status !== 'ready')

export const attachmentsMetadata = (files: ReadonlyArray<Attachment>) =>
	files.flatMap((file) => (file.status === 'ready' && file.metadata ? [file.metadata] : []))
