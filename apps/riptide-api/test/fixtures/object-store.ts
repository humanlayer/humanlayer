import { Effect, Layer } from 'effect'

import { S3 } from '../../src/effects/services/s3/s3.service'
import type { IS3Service } from '../../src/lib/s3-service'
import { createMockS3Service } from '../mocks'

const ORIGIN = 'https://object-store.test'

/** Signed URLs and the objects behind them, so a test can see one upload replace another. */
export function createInMemoryObjectStore() {
	const objects = new Map<string, string>()
	const urlOf = (key: string) => `${ORIGIN}/${encodeURIComponent(key)}`
	const keyOf = (url: string) => decodeURIComponent(new URL(url).pathname.slice(1))

	const service: IS3Service = createMockS3Service({
		getPresignedUploadUrl: async (key) => urlOf(key),
		getPresignedDownloadUrl: async (key) => urlOf(key),
	})
	const layer = Layer.succeed(S3, {
		getPresignedUploadUrl: (key) => Effect.succeed(urlOf(key)),
		getPresignedDownloadUrl: (key) => Effect.succeed(urlOf(key)),
		presignUpload: ({ key }) => Effect.succeed(urlOf(key)),
		presignDownload: ({ key }) => Effect.succeed(urlOf(key)),
		uploadArtifactBytes: () => Effect.die('unused'),
	})

	return {
		objects,
		service,
		layer,
		/** What a client does with an upload URL. */
		put: (url: string, bytes: string) => void objects.set(keyOf(url), bytes),
	}
}
