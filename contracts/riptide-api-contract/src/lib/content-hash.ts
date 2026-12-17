import z from 'zod/v4'

/** SHA-256 in lowercase hex, the only hash that the API puts in a storage key. */
export const sha256HexSchema = z.string().regex(/^[0-9a-f]{64}$/)
