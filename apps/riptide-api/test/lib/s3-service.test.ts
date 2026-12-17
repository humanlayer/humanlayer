import { createHash } from 'node:crypto'

import { describe, expect, test } from 'vitest'

import { checksumHeaders, S3Service } from '../../src/lib/s3-service'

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

	test('a download can answer with the type of the file that asks', async () => {
		const typed = new URL(await service.getPresignedDownloadUrl('key', undefined, 'text/html'))
		expect(typed.searchParams.get('response-content-type')).toBe('text/html')
		const plain = new URL(await service.getPresignedDownloadUrl('key'))
		expect(plain.searchParams.has('response-content-type')).toBe(false)
	})
})
