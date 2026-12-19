import { createHash } from 'node:crypto'

import { Effect, Layer } from 'effect'

import { S3CopyError } from '../../src/effects/services/s3/s3.errors'
import { S3 } from '../../src/effects/services/s3/s3.service'
import type { IS3Service } from '../../src/lib/s3-service'
import { createMockS3Service } from '../mocks'

const ORIGIN = 'https://object-store.test'

/** Signed URLs and the objects behind them, so a test can see one upload replace another. */
export function createInMemoryObjectStore() {
	const objects = new Map<string, string>()
	/** Set `refuse` to make storage fail every copy, as when it is down. */
	const copies = { refuse: false }
	const urlOf = (key: string, params: Record<string, string | undefined> = {}) => {
		const url = new URL(`${ORIGIN}/${encodeURIComponent(key)}`)
		for (const [name, value] of Object.entries(params)) if (value) url.searchParams.set(name, value)
		return url.href
	}
	const keyOf = (url: string) => decodeURIComponent(new URL(url).pathname.slice(1))

	const service: IS3Service = createMockS3Service({
		getPresignedUploadUrl: async (key) => urlOf(key),
		getPresignedDownloadUrl: async (key) => urlOf(key),
	})
	const layer = Layer.succeed(S3, {
		getPresignedUploadUrl: (key) => Effect.succeed(urlOf(key)),
		getPresignedDownloadUrl: (key) => Effect.succeed(urlOf(key)),
		presignUpload: ({ key, sha256 }) => Effect.succeed(urlOf(key, { sha256 })),
		presignDownload: ({ key, contentType }) => Effect.succeed(urlOf(key, { contentType })),
		uploadArtifactBytes: () => Effect.die('unused'),
		copyObject: ({ from, to }) => {
			const bytes = objects.get(from)
			if (copies.refuse) return Effect.fail(new S3CopyError({ isMissingSource: false, cause: 'refused' }))
			if (bytes === undefined) return Effect.fail(new S3CopyError({ isMissingSource: true, cause: 'NoSuchKey' }))
			return Effect.sync(() => void objects.set(to, bytes))
		},
	})

	return {
		objects,
		copies,
		service,
		layer,
		/** What a client does with an upload URL. Like S3, refuses bytes that don't match a signed hash. */
		put: (url: string, bytes: string, headers: Record<string, string> = {}) => {
			const signed = new URL(url).searchParams.get('sha256')
			if (signed) {
				const checksum = createHash('sha256').update(bytes).digest()
				if (headers['x-amz-checksum-sha256'] !== Buffer.from(signed, 'hex').toString('base64'))
					throw new Error('AccessDenied')
				if (checksum.toString('hex') !== signed) throw new Error('XAmzContentChecksumMismatch')
			}
			objects.set(keyOf(url), bytes)
		},
		/** What a client does with a download URL. */
		get: (url: string) => objects.get(keyOf(url)),
	}
}
