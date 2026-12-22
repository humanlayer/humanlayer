import { createHash } from 'node:crypto'

import { describe, expect, test } from 'vitest'

import { checksumHeaders, isMissingObjectError, S3Service } from '../../src/lib/s3-service'

test('a missing object is a 403 when the API may not list the bucket', () => {
	const failed = (httpStatusCode: number) => isMissingObjectError({ name: 'Error', $metadata: { httpStatusCode } })
	expect([404, 403, 500].map(failed)).toEqual([true, true, false])
})

describe('signed S3 URLs', () => {
	const service = new S3Service('artifacts', 'us-east-1', 'https://s3.test', {
		accessKeyId: 'test',
		secretAccessKey: 'test',
	})
	const sha256 = createHash('sha256').update('bytes')
	const [hex, base64] = [sha256.copy().digest('hex'), sha256.copy().digest('base64')]

	test('an upload with a hash needs the checksum header, which is what makes S3 check the bytes', async () => {
		const { searchParams } = new URL(await service.getPresignedUploadUrl('key', 'image/png', undefined, hex))
		expect(searchParams.get('X-Amz-SignedHeaders')?.split(';')).toContain('x-amz-checksum-sha256')
		expect([...searchParams.keys()]).not.toContain('x-amz-checksum-sha256')
		expect(checksumHeaders(hex)).toEqual({ 'x-amz-checksum-sha256': base64 })
	})

	test('an upload without a hash needs no header that older hosts and apps do not send', async () => {
		const { searchParams } = new URL(await service.getPresignedUploadUrl('key', 'image/png'))
		expect(searchParams.get('X-Amz-SignedHeaders')).toBe('host')
	})
})
