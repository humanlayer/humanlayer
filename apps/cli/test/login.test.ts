import { spawnSync } from 'node:child_process'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { loadSession, saveSession } from '../src/auth/storage'
import { loginCommand } from '../src/commands/login'

const config = {
	workosClientId: 'client_test',
	apiOrigin: 'http://local-evaluation.test',
	syncOrigin: 'http://sync.test',
	appOrigin: 'http://app.test',
	cloudOrigin: 'http://cloud.test',
}
const evaluation = { organizationId: 'org_evaluation', organizationName: 'HumanLayer Local Evaluation' }
const otherOrgId = 'org_other'

function fakeSession(org: string) {
	return {
		access_token: `header.${Buffer.from(JSON.stringify({ org_id: org })).toString('base64url')}.signature`,
		refresh_token: `refresh-${org}`,
		expires_at: Date.now() + 3600_000,
		user_id: 'user_test',
		organization_id: org,
	}
}

let directory: string
beforeEach(async () => {
	directory = await mkdtemp(join(tmpdir(), 'humanlayer-login-'))
	vi.stubEnv('HUMANLAYER_RIPTIDE_HOME', directory)
	vi.spyOn(console, 'log').mockImplementation(() => undefined)
	vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(async () => {
	vi.restoreAllMocks()
	vi.unstubAllEnvs()
	await rm(directory, { recursive: true, force: true })
})

function mockApi(refreshedOrg?: string, multiOrg = false) {
	return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
		const request = new Request(input, init)
		if (request.url === 'https://api.workos.com/user_management/authorize/device') {
			return Response.json({
				device_code: 'test-device-code',
				user_code: 'test-user-code',
				verification_uri: 'https://login.test',
				verification_uri_complete: 'https://login.test/device',
				interval: 0,
			})
		}
		if (request.url === 'https://api.workos.com/user_management/authenticate') {
			const device = fakeSession(refreshedOrg ? otherOrgId : evaluation.organizationId)
			return Response.json({
				access_token: device.access_token,
				refresh_token: device.refresh_token,
				user: { id: device.user_id, email: 'test@example.test' },
			})
		}
		if (request.url === `${config.apiOrigin}/rpc/api/v1/auth/user/organizations/list`) {
			const organizations = multiOrg
				? [{ organizationId: otherOrgId, organizationName: 'Other' }, evaluation]
				: [evaluation]
			return Response.json({ organizations, activeOrganizationId: 'internal-uuid' })
		}
		if (!refreshedOrg) throw new Error('Unexpected refresh')
		expect(request.url).toBe(`${config.apiOrigin}/rpc/api/v1/auth/token/refresh`)
		expect(request.headers.has('authorization')).toBe(false)
		expect(await request.json()).toEqual({
			organizationId: evaluation.organizationId,
			refreshToken: `refresh-${otherOrgId}`,
		})
		const refreshed = fakeSession(refreshedOrg)
		return Response.json({ accessToken: refreshed.access_token, refreshToken: refreshed.refresh_token })
	})
}

describe('login session persistence', () => {
	it('persists the matching WorkOS org without refreshing against an internal org ID', async () => {
		const fetch = mockApi()

		await loginCommand('dev', config)

		expect(fetch).toHaveBeenCalledTimes(3)
		expect(await loadSession('dev')).toMatchObject({
			...fakeSession(evaluation.organizationId),
			expires_at: expect.any(Number),
		})
		if (process.platform !== 'win32') {
			expect((await stat(join(directory, 'workos-session-dev.json'))).mode & 0o777).toBe(0o600)
		}
	})

	it('writes the selected organization and rotated credentials after switching', async () => {
		const input = new PassThrough()
		vi.spyOn(process, 'stdin', 'get').mockReturnValue(input as unknown as typeof process.stdin)
		vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
		input.end('2\n')
		const fetch = mockApi(evaluation.organizationId, true)

		await loginCommand('dev', config)

		expect(fetch).toHaveBeenCalledTimes(4)
		expect(await loadSession('dev')).toMatchObject({
			organization_id: evaluation.organizationId,
			refresh_token: `refresh-${evaluation.organizationId}`,
		})
		for (let processIndex = 0; processIndex < 2; processIndex++) {
			const child = spawnSync(
				'bun',
				[
					'--no-env-file',
					'--eval',
					`import { resolveWorkOSToken } from ${JSON.stringify(new URL('../src/auth/index.ts', import.meta.url).href)};
					globalThis.fetch = () => { throw new Error('Unexpected network request in fresh process') };
					console.log(JSON.stringify(await resolveWorkOSToken('dev', ${JSON.stringify(config)})));`,
				],
				{
					cwd: directory,
					env: { PATH: process.env.PATH, HUMANLAYER_RIPTIDE_HOME: directory },
					encoding: 'utf8',
					timeout: 10_000,
				},
			)
			expect(child.error).toBeUndefined()
			expect(child.status, child.stderr).toBe(0)
			expect(JSON.parse(child.stdout)).toEqual({
				...fakeSession(evaluation.organizationId),
				expires_at: expect.any(Number),
			})
		}
	})

	it('preserves the existing login when the refresh does not match the selection', async () => {
		const existing = fakeSession(evaluation.organizationId)
		await saveSession('dev', existing)
		mockApi(otherOrgId)
		const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
			throw new Error('test exit')
		})

		await expect(loginCommand('dev', config)).rejects.toThrow('test exit')

		expect(exit).toHaveBeenCalledWith(1)
		expect(console.error).toHaveBeenCalledWith(
			'Login failed: The refreshed session does not match the selected organization.',
		)
		expect(await loadSession('dev')).toEqual(existing)
	})
})
