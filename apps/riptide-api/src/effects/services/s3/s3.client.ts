import { Context, Effect } from 'effect'

import { isMissingObjectError, S3Service as LegacyS3Service } from '../../../lib/s3-service'
import { S3CopyError, S3PresignError } from './s3.errors'
import type { CopyObjectInput, PresignedDownloadInput, PresignedUploadInput } from './s3.schema'

export interface S3PresigningAdapterShape {
	readonly presignDownload: (input: PresignedDownloadInput) => Effect.Effect<string, S3PresignError>
	readonly presignUpload: (input: PresignedUploadInput) => Effect.Effect<string, S3PresignError>
	readonly copyObject: (input: CopyObjectInput) => Effect.Effect<void, S3CopyError>
}

export class S3PresigningAdapter extends Context.Service<S3PresigningAdapter, S3PresigningAdapterShape>()(
	'S3PresigningAdapter',
) {}

export const makeLegacyS3PresigningAdapter = (legacy: LegacyS3Service): S3PresigningAdapterShape => ({
	presignDownload: (input) =>
		Effect.tryPromise({
			try: () => legacy.getPresignedDownloadUrl(input.key, input.expiresInMinutes, input.contentType),
			catch: (cause) => new S3PresignError({ operation: 'download', cause }),
		}),
	presignUpload: (input) =>
		Effect.tryPromise({
			try: () => legacy.getPresignedUploadUrl(input.key, input.contentType, input.expiresInMinutes, input.sha256),
			catch: (cause) => new S3PresignError({ operation: 'upload', cause }),
		}),
	copyObject: ({ from, to }) =>
		Effect.tryPromise({
			try: () => legacy.copyObject(from, to),
			catch: (cause) => new S3CopyError({ isMissingSource: isMissingObjectError(cause), cause }),
		}),
})
