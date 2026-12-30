/** A response from file storage (S3) that refused a transfer. */
export class FileStorageError extends Error {
	readonly status: number
	/** S3's own error code, such as `SignatureDoesNotMatch`. */
	readonly code: string | undefined

	constructor(action: 'upload' | 'download', status: number, code?: string, detail?: string) {
		const reason = [code, detail && `(${detail})`].filter(Boolean).join(' ')
		super(`File storage refused the ${action}: HTTP ${status}${reason && ` ${reason}`}`)
		this.name = 'FileStorageError'
		this.status = status
		this.code = code
	}

	/**
	 * Reads S3's reason from its XML answer. Only the code and the message, because other fields can
	 * hold the request's credentials.
	 */
	static async from(action: 'upload' | 'download', response: Response): Promise<FileStorageError> {
		const body = await response.text().catch(() => '')
		const field = (name: string) => new RegExp(`<${name}>([^<]{1,300})</${name}>`).exec(body)?.[1]
		return new FileStorageError(action, response.status, field('Code'), field('Message'))
	}
}
