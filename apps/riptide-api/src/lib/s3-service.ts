import {
	CopyObjectCommand,
	GetObjectCommand,
	PutObjectCommand,
	S3Client,
	type S3ClientConfig,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

/**
 * Interface for S3 presigned URL generation.
 * Enables mocking in tests without requiring real S3 credentials.
 */
export interface IS3Service {
	/** With `sha256`, storage takes only those bytes, and the PUT must send `checksumHeaders(sha256)`. */
	getPresignedUploadUrl(key: string, contentType: string, expiresInMinutes?: number, sha256?: string): Promise<string>
	/** With `contentType`, the response has that type instead of the one the bytes were uploaded with. */
	getPresignedDownloadUrl(key: string, expiresInMinutes?: number, contentType?: string): Promise<string>
}

const CHECKSUM_HEADER = 'x-amz-checksum-sha256'
const hexToBase64 = (hex: string) => Buffer.from(hex, 'hex').toString('base64')

export function checksumHeaders(sha256: string) {
	return { [CHECKSUM_HEADER]: hexToBase64(sha256) }
}

/**
 * Whether S3 failed because the key has no object. Without permission to list the bucket, which the API doesn't
 * need otherwise, S3 answers 403 instead of 404.
 */
export function isMissingObjectError(error: unknown): boolean {
	if (typeof error !== 'object' || error === null) return false
	const { name, $metadata } = error as { name?: unknown; $metadata?: { httpStatusCode?: unknown } }
	return name === 'NoSuchKey' || $metadata?.httpStatusCode === 404 || $metadata?.httpStatusCode === 403
}

/**
 * Production implementation using AWS SDK v3.
 * Automatically discovers IAM credentials from ECS task roles.
 */
export class S3Service implements IS3Service {
	private client: S3Client
	private bucket: string

	constructor(
		bucket: string,
		region: string,
		endpoint?: string,
		credentials?: { accessKeyId: string; secretAccessKey: string },
	) {
		this.bucket = bucket
		const clientConfig: S3ClientConfig = {
			region,
		}
		if (endpoint) {
			clientConfig.endpoint = endpoint
			clientConfig.forcePathStyle = true
		}
		if (credentials) clientConfig.credentials = credentials
		this.client = new S3Client(clientConfig)
	}

	async getPresignedUploadUrl(
		key: string,
		contentType: string,
		expiresInMinutes = 15,
		sha256?: string,
	): Promise<string> {
		return getSignedUrl(
			this.client,
			new PutObjectCommand({
				Bucket: this.bucket,
				Key: key,
				ContentType: contentType,
				ChecksumSHA256: sha256 ? hexToBase64(sha256) : undefined,
			}),
			{
				expiresIn: Math.ceil(expiresInMinutes * 60),
				// The signer would move the checksum into the URL, where S3 doesn't check it.
				unhoistableHeaders: new Set([CHECKSUM_HEADER]),
			},
		)
	}

	/** Copies the bytes and their type to another key in the bucket. */
	async copyObject(from: string, to: string): Promise<void> {
		const source = `${this.bucket}/${from.split('/').map(encodeURIComponent).join('/')}`
		await this.client.send(new CopyObjectCommand({ Bucket: this.bucket, Key: to, CopySource: source }))
	}

	async getPresignedDownloadUrl(key: string, expiresInMinutes = 10080, contentType?: string): Promise<string> {
		return getSignedUrl(
			this.client,
			new GetObjectCommand({ Bucket: this.bucket, Key: key, ResponseContentType: contentType }),
			{ expiresIn: expiresInMinutes * 60 },
		)
	}
}
