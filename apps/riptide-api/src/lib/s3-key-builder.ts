import { randomUUID } from 'node:crypto'

import { sha256HexSchema } from '@humanlayer/riptide-api-contract/lib/content-hash'

import { normalizeSubpath } from './normalize-subpath'

/** Where a file was stored before images had history. Saving again replaces the bytes. */
export function buildS3Key(organizationId: string, taskId: string, subpath: string): string {
	const normalizedSubpath = normalizeSubpath(subpath)
	return `${organizationId}/${taskId}/${normalizedSubpath}`
}

/**
 * Where bytes are stored by their content, or undefined for a hash that isn't SHA-256. Files with the
 * same bytes share this key. So only sign an upload to it that storage checks against the hash.
 */
export function buildBlobKey(organizationId: string, taskId: string, contentHash: string): string | undefined {
	return isSha256(contentHash) ? `${organizationId}/${taskId}/blobs/${contentHash}` : undefined
}

/** A new key on every call, for an upload that storage can't check. */
export function buildUncheckedBlobKey(organizationId: string, taskId: string, contentHash: string): string {
	const prefix = isSha256(contentHash) ? `${contentHash}-` : ''
	return `${organizationId}/${taskId}/blobs/${prefix}${randomUUID()}`
}

/** Whether `buildBlobKey` makes this key. A file named `blobs/<hash>` would get the same one. */
export function isBlobKey(key: string): boolean {
	const [organizationId, taskId, folder, contentHash, ...rest] = key.split('/')
	return (
		Boolean(organizationId && taskId && folder === 'blobs' && contentHash && isSha256(contentHash)) && !rest.length
	)
}

const isSha256 = (hash: string) => sha256HexSchema.safeParse(hash).success
