/**
 * Maximum allowed size for text content in artifacts.
 * Text artifacts are stored directly in PostgreSQL, competing with operational queries.
 * 10MB is generous for code files while being more conservative than the 50MB binary limit.
 */
export const MAX_TEXT_CONTENT_BYTES = 10 * 1024 * 1024 // 10 MB

/** Maximum request size for daemon CodeLayer state uploads. */
export const MAX_CODELAYER_STATE_BYTES = 50 * 1024 * 1024 // 50 MB

const DEFAULT_HOST_UPLOAD_LIMIT_MB = 200
/** S3 takes at most 5 GB in one request. */
const LARGEST_HOST_UPLOAD_LIMIT_MB = 5 * 1024

/** Reads HOST_UPLOAD_LIMIT_MB. A bad value stops the server from starting, instead of refusing uploads later. */
export function parseHostUploadLimitMb(value: string | undefined): number {
	if (!value?.trim()) return DEFAULT_HOST_UPLOAD_LIMIT_MB
	const limit = Number(value)
	if (!Number.isInteger(limit) || limit < 1 || limit > LARGEST_HOST_UPLOAD_LIMIT_MB) {
		throw new Error(`HOST_UPLOAD_LIMIT_MB must be a whole number from 1 to ${LARGEST_HOST_UPLOAD_LIMIT_MB}`)
	}
	return limit
}

const HOST_UPLOAD_LIMIT_MB = parseHostUploadLimitMb(process.env.HOST_UPLOAD_LIMIT_MB)

/**
 * Why a host, the CLI or a session plugin can't upload a file of this size, or undefined when it can.
 * Files that users attach in the composer have their own limit.
 */
export function hostUploadRefusal(fileSizeBytes: number): string | undefined {
	if (fileSizeBytes <= HOST_UPLOAD_LIMIT_MB * 1024 * 1024) return undefined
	return `File size exceeds maximum of ${HOST_UPLOAD_LIMIT_MB} MB`
}
