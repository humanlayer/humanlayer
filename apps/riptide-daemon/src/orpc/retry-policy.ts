import { isDefinedError } from '@orpc/client'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

const TRANSIENT_HTTP_STATUSES = new Set([408, 425, 429])

const HttpFailureEnvelope = Schema.Struct({
	status: Schema.optionalKey(Schema.Number),
	response: Schema.optionalKey(Schema.Unknown),
	cause: Schema.optionalKey(Schema.Unknown),
})

function statusFromUnknown(value: unknown): number | undefined {
	const envelope = Option.getOrUndefined(Schema.decodeUnknownOption(HttpFailureEnvelope)(value))
	if (envelope === undefined) return undefined
	if (envelope.status !== undefined) return envelope.status

	if (envelope.response !== undefined) {
		const responseStatus = statusFromUnknown(envelope.response)
		if (responseStatus !== undefined) return responseStatus
	}

	if (envelope.cause !== undefined) return statusFromUnknown(envelope.cause)

	return undefined
}

export function getHttpStatus(error: unknown): number | undefined {
	return statusFromUnknown(error)
}

/**
 * Whether the API refused the daemon itself, which ends it. A 403 for an artifact is about that one
 * file or task, unless its code says that the token was refused.
 */
export function isAuthFailure(error: unknown, path: readonly string[]): boolean {
	if (!(error instanceof Error) || !isDefinedError(error)) return false
	const { status, code } = error as { status?: number; code?: string }
	if (status === 403 && path[0] === 'artifacts') return code === 'UNAUTHORIZED'
	return status === 401 || status === 403
}

export function shouldRetryORPCRequest(error: unknown): boolean {
	const status = getHttpStatus(error)
	if (status === undefined) return true
	return TRANSIENT_HTTP_STATUSES.has(status) || status >= 500
}
