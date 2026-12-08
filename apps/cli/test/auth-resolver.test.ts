import { describe, expect, it } from 'vitest'

import { refreshWorkOSToken, resolveWorkOSTokenWithDeps } from '../src/auth'
import { accessTokenExpiresAt, isSessionExpired, type WorkOSSession } from '../src/auth/storage'

const envConfig = { apiOrigin: 'http://api.test', syncOrigin: 'http://sync.test', workosClientId: 'client_test' }

// Unsigned JWT with the given claims. The CLI only reads `exp`; the API checks signatures.
function jwt(claims: Record<string, unknown>): string {
	const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
	return `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode(claims)}.signature`
}

const nowSeconds = () => Math.floor(Date.now() / 1000)

function session(overrides: Partial<WorkOSSession> = {}): WorkOSSession {
	return {
		access_token: 'access-old',
		refresh_token: 'refresh-old',
		expires_at: Date.now() + 60 * 60 * 1000,
		user_id: 'user-1',
		organization_id: 'org-1',
		...overrides,
	}
}

describe('resolveWorkOSToken', () => {
	it('returns a non-expired stored token', async () => {
		let saved: WorkOSSession | undefined
		const stored = session()
		const resolved = await resolveWorkOSTokenWithDeps('local', envConfig, {
			load: async () => stored,
			save: async (_env, value) => {
				saved = value
			},
			refresh: refreshWorkOSToken,
		})

		expect(resolved).toEqual(stored)
		expect(saved).toBeUndefined()
	})

	it('refreshes and persists a near-expiry token without bearer auth', async () => {
		let saved: WorkOSSession | undefined
		const stored = session({ expires_at: Date.now() + 10 * 1000 })
		const resolved = await resolveWorkOSTokenWithDeps('local', envConfig, {
			load: async () => stored,
			save: async (_env, value) => {
				saved = value
			},
			refresh: async (_apiOrigin, refreshToken) => {
				expect(refreshToken).toBe('refresh-old')
				return { accessToken: 'access-new', refreshToken: 'refresh-new' }
			},
		})

		expect(resolved.access_token).toBe('access-new')
		expect(resolved.refresh_token).toBe('refresh-new')
		expect(saved?.access_token).toBe('access-new')
	})

	it('re-reads disk after a refresh race', async () => {
		const expired = session({ expires_at: Date.now() - 1000 })
		const rotated = session({ access_token: 'access-rotated', refresh_token: 'refresh-rotated' })
		let loads = 0
		const resolved = await resolveWorkOSTokenWithDeps('local', envConfig, {
			load: async () => (++loads === 1 ? expired : rotated),
			save: async () => undefined,
			refresh: async () => {
				throw new Error('already rotated')
			},
		})

		expect(resolved).toEqual(rotated)
	})

	it('throws clear login guidance for missing non-interactive creds', async () => {
		await expect(
			resolveWorkOSTokenWithDeps('local', envConfig, {
				load: async () => null,
				save: async () => undefined,
				refresh: refreshWorkOSToken,
			}),
		).rejects.toThrow('Run `humanlayer login` first')
	})
})

describe('access token expiry', () => {
	it('reads exp from a JWT access token', () => {
		const exp = nowSeconds() + 300
		expect(accessTokenExpiresAt(jwt({ iat: exp - 300, exp }))).toBe(exp * 1000)
	})

	it('returns null for tokens without a readable exp', () => {
		expect(accessTokenExpiresAt('not-a-jwt')).toBeNull()
		expect(accessTokenExpiresAt('a.!!!.c')).toBeNull()
		expect(accessTokenExpiresAt(jwt({ sub: 'user-1' }))).toBeNull()
	})

	it('does not treat a fresh 5 minute token as expired', () => {
		const exp = nowSeconds() + 300
		expect(isSessionExpired(session({ access_token: jwt({ exp }), expires_at: exp * 1000 }))).toBe(false)
	})

	it('treats a session as expired when the token exp has passed, even if expires_at was guessed an hour out', () => {
		const stale = session({
			access_token: jwt({ exp: nowSeconds() - 60 }),
			expires_at: Date.now() + 55 * 60 * 1000,
		})
		expect(isSessionExpired(stale)).toBe(true)
	})

	it('refreshes a stale session from an older CLI and saves the new token exp', async () => {
		let saved: WorkOSSession | undefined
		const stored = session({
			access_token: jwt({ exp: nowSeconds() - 60 }),
			expires_at: Date.now() + 55 * 60 * 1000,
		})
		const newExp = nowSeconds() + 300
		const newToken = jwt({ iat: newExp - 300, exp: newExp })

		const resolved = await resolveWorkOSTokenWithDeps('local', envConfig, {
			load: async () => stored,
			save: async (_env, value) => {
				saved = value
			},
			refresh: async () => ({ accessToken: newToken, refreshToken: 'refresh-new' }),
		})

		expect(resolved.access_token).toBe(newToken)
		expect(saved?.expires_at).toBe(newExp * 1000)
	})
})
