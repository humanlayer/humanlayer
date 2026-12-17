import type { ArtifactData } from '@/collections/types'

import { hashText } from './files'

/** The content of a row. */
export interface Content {
	/** The bytes, or the path of a downloaded file that holds them. */
	readonly data: Uint8Array | string
	/** In the format of the row's hash. */
	readonly hash: string
}

export const isStoredInS3 = (row: ArtifactData) => row.storage_type === 's3'

/** A text row carries its content, so its hash can't disagree with it. */
export const contentHashOf = (row: ArtifactData) => (isStoredInS3(row) ? row.content_hash : hashText(row.content))
