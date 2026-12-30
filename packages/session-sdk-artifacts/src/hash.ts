// The two hashes a task file can have in the cloud: text files are hashed as text, others by their bytes.

import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'

/** Content hash for artifact dedup: base64url(sha256("'" + s + "'")), ohash-style. */
export function ohash(s: string): string {
	const wrapped = `'${s.replaceAll('\0', '')}'`
	return createHash('sha256').update(wrapped, 'utf8').digest('base64url')
}

/** The hex SHA-256 of a file's bytes, without reading the whole file into memory. */
export async function sha256File(path: string): Promise<string> {
	const hash = createHash('sha256')
	await pipeline(createReadStream(path), hash)
	return hash.digest('hex')
}
