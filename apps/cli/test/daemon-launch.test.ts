import { createServer, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'

import { ORPCError } from '@orpc/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
	formatDaemonLaunchError,
	loginCommandForEnvironment,
	resolveDaemonCredential,
} from '../src/commands/daemon-launch'
import type { EnvironmentConfig } from '../src/lib/macros'

const HOST_ID = '8f1d7a4e-3c2b-4f6a-9e1d-2b7c5a9e0f31'

vi.mock('../src/lib/host-id', () => ({ getHostId: async () => HOST_ID }))

describe('daemon launch errors', () => {
	it.each([
		['prod', 'humanlayer login'],
		['beta', 'humanlayer --beta login'],
		['dev', 'humanlayer --dev login'],
		['local', 'humanlayer --local login'],
	] as const)('shows the correct login command for %s', (environment, loginCommand) => {
		const error = new ORPCError('ORGANIZATION_REQUIRED', {
			status: 403,
			data: { message: 'Please select an organization to continue' },
		})

		expect(loginCommandForEnvironment(environment)).toBe(loginCommand)
		expect(formatDaemonLaunchError(error, environment)).toBe(
			`Could not launch daemon because the CLI is not signed in to an organization.\nRun \`${loginCommand}\`, then try again.`,
		)
	})

	it('leaves other errors unchanged', () => {
		expect(formatDaemonLaunchError(new Error('Connection failed'), 'prod')).toBe(
			'Failed to launch daemon: Connection failed',
		)
	})
})

interface RecordedRequest {
	method: string | undefined
	url: string | undefined
	headers: IncomingHttpHeaders
	body: string
}

describe('resolveDaemonCredential', () => {
	const closers: Array<() => void> = []

	afterEach(() => {
		for (const close of closers.splice(0)) close()
	})

	async function startApi(): Promise<{ envConfig: EnvironmentConfig; requests: RecordedRequest[] }> {
		const requests: RecordedRequest[] = []
		const server = createServer((req, res) => {
			let body = ''
			req.on('data', (chunk) => (body += chunk))
			req.on('end', () => {
				requests.push({ method: req.method, url: req.url, headers: req.headers, body })
				res.writeHead(200, { 'content-type': 'application/json' })
				res.end(JSON.stringify({ token: 'daemon-token' }))
			})
		})
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
		closers.push(() => server.close())
		const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
		return {
			envConfig: {
				workosClientId: 'client_test',
				apiOrigin: origin,
				syncOrigin: origin,
				cloudOrigin: origin,
				appOrigin: origin,
			},
			requests,
		}
	}

	it('exchanges a personal access token for a daemon token for this host', async () => {
		const { envConfig, requests } = await startApi()

		const credential = await resolveDaemonCredential('local', envConfig, { pat: 'pat-from-flag' }, {})

		expect(credential).toEqual({ token: 'daemon-token', source: 'personal-access-token' })
		expect(requests).toHaveLength(1)
		expect(requests[0]?.method).toBe('POST')
		expect(requests[0]?.url).toBe('/rpc/api/v1/auth/daemon/token/create')
		expect(requests[0]?.headers.authorization).toBe('Bearer pat-from-flag')
		expect(JSON.parse(requests[0]?.body ?? '')).toEqual({ hostId: HOST_ID })
	})

	it('reads the personal access token from HUMANLAYER_PAT', async () => {
		const { envConfig, requests } = await startApi()

		const credential = await resolveDaemonCredential('local', envConfig, {}, { HUMANLAYER_PAT: 'pat-from-env' })

		expect(credential.source).toBe('personal-access-token')
		expect(requests[0]?.headers.authorization).toBe('Bearer pat-from-env')
	})

	it('prefers an explicit daemon token over a personal access token', async () => {
		const { envConfig, requests } = await startApi()

		const credential = await resolveDaemonCredential(
			'local',
			envConfig,
			{ token: 'explicit-daemon-token' },
			{ HUMANLAYER_PAT: 'pat-from-env' },
		)

		expect(credential).toEqual({ token: 'explicit-daemon-token', source: 'explicit-token' })
		expect(requests).toHaveLength(0)
	})
})
