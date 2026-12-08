import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

import type { EnvironmentName } from '../lib/macros'

function credentialsDir(): string {
	return process.env.HUMANLAYER_RIPTIDE_HOME ?? join(homedir(), '.humanlayer', 'riptide')
}

function sessionFile(env: EnvironmentName): string {
	return join(credentialsDir(), `workos-session-${env}.json`)
}

export interface WorkOSSession {
	access_token: string
	refresh_token: string
	expires_at: number // Unix timestamp in milliseconds
	user_id: string
	organization_id: string
}

export async function saveSession(env: EnvironmentName, session: WorkOSSession): Promise<void> {
	await mkdir(credentialsDir(), { recursive: true })
	await writeFile(sessionFile(env), JSON.stringify(session, null, 2))
}

export async function loadSession(env: EnvironmentName): Promise<WorkOSSession | null> {
	try {
		const data = JSON.parse(await readFile(sessionFile(env), 'utf8')) as unknown
		if (
			data !== null &&
			typeof data === 'object' &&
			'access_token' in data &&
			typeof (data as Record<string, unknown>).access_token === 'string' &&
			'refresh_token' in data &&
			typeof (data as Record<string, unknown>).refresh_token === 'string' &&
			'expires_at' in data &&
			typeof (data as Record<string, unknown>).expires_at === 'number'
		) {
			return data as WorkOSSession
		}
		// Corrupted file — remove it
		await rm(sessionFile(env), { force: true })
	} catch {
		await rm(sessionFile(env), { force: true })
	}
	return null
}

export async function clearSession(env: EnvironmentName): Promise<void> {
	await rm(sessionFile(env), { force: true })
}

/**
 * Read the `exp` claim from a JWT access token, in milliseconds.
 * The signature is not checked: the API verifies the token. This only decides when to refresh.
 * Returns null when the token is not a readable JWT with a numeric `exp`.
 */
export function accessTokenExpiresAt(accessToken: string): number | null {
	const payload = accessToken.split('.')[1]
	if (!payload) return null
	try {
		const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as unknown
		if (claims !== null && typeof claims === 'object' && 'exp' in claims && typeof claims.exp === 'number') {
			return claims.exp * 1000
		}
	} catch {
		// Not a JWT
	}
	return null
}

/**
 * When to treat a new access token as expired. Uses the token's own `exp`,
 * so a short WorkOS access token lifetime is respected. If `exp` cannot be read,
 * the token counts as expired now and the next call refreshes it.
 */
export function sessionExpiresAt(accessToken: string): number {
	return accessTokenExpiresAt(accessToken) ?? Date.now()
}

// Refresh this long before expiry. Must stay well below the shortest access token
// lifetime (WorkOS can issue 5 minute tokens), or every call would refresh.
const EXPIRY_BUFFER_MS = 30 * 1000

export function isSessionExpired(session: WorkOSSession): boolean {
	// Also check the token's own `exp`: sessions saved by older CLI versions
	// stored a guessed one-hour `expires_at` that can outlive the token.
	const tokenExpiresAt = accessTokenExpiresAt(session.access_token) ?? Number.POSITIVE_INFINITY
	const expiresAt = Math.min(session.expires_at, tokenExpiresAt)
	return Date.now() >= expiresAt - EXPIRY_BUFFER_MS
}
