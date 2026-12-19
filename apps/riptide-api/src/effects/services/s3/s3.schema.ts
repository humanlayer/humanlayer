import * as Schema from 'effect/Schema'

export const S3ObjectKey = Schema.NonEmptyString

export const UploadArtifactBytesInput = Schema.Struct({
	key: S3ObjectKey,
	contentType: Schema.NonEmptyString,
	bytes: Schema.Uint8Array,
})
export interface UploadArtifactBytesInput extends Schema.Schema.Type<typeof UploadArtifactBytesInput> {}

export const PresignedUploadInput = Schema.Struct({
	key: S3ObjectKey,
	contentType: Schema.NonEmptyString,
	expiresInMinutes: Schema.optionalKey(Schema.Number),
	/** In hex. Storage then takes only these bytes, and the PUT must send `checksumHeaders(sha256)`. */
	sha256: Schema.optionalKey(Schema.String),
})
export interface PresignedUploadInput extends Schema.Schema.Type<typeof PresignedUploadInput> {}

/** Within the bucket. One call copies up to 5 GB. */
export const CopyObjectInput = Schema.Struct({
	from: S3ObjectKey,
	to: S3ObjectKey,
})
export interface CopyObjectInput extends Schema.Schema.Type<typeof CopyObjectInput> {}

export const PresignedDownloadInput = Schema.Struct({
	key: S3ObjectKey,
	expiresInMinutes: Schema.optionalKey(Schema.Number),
	/** The type to answer with, instead of the one the bytes were uploaded with. */
	contentType: Schema.optionalKey(Schema.String),
})
export interface PresignedDownloadInput extends Schema.Schema.Type<typeof PresignedDownloadInput> {}
