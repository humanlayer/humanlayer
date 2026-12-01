import { WorkOS } from '@workos-inc/node'

import { requireEnvironment } from './environment'

// Lazy-loaded values (loaded on first use to avoid requiring env vars at module load)
let _workosApiKey: string | null = null
let _workosClientId: string | null = null
let _workosRedirectUri: string | null = null
let _workos: WorkOS | null = null
let _jwksUrl: string | null = null

/**
 * DEV ONLY. `WORKOS_API_HOSTNAME=host[:port]` points the WorkOS SDK (and so the JWKS URL derived from it) at a local
 * fake WorkOS over plain HTTP: see apps/devstack/src/fake-workos/README.md. Unset, the SDK talks to api.workos.com.
 */
export function workosSdkOptions(): { apiHostname: string; port: number | undefined; https: false } | undefined {
	const [apiHostname, port] = (process.env.WORKOS_API_HOSTNAME ?? '').split(':')
	if (!apiHostname) return undefined
	return { apiHostname, port: port ? Number(port) : undefined, https: false }
}

// Export getters for environment variables
export function getWorkosApiKey(): string {
	if (!_workosApiKey) {
		_workosApiKey = requireEnvironment('WORKOS_API_KEY')
	}
	return _workosApiKey
}

export function getWorkosClientId(): string {
	if (!_workosClientId) {
		_workosClientId = requireEnvironment('WORKOS_CLIENT_ID')
	}
	return _workosClientId
}

export function getWorkosRedirectUri(): string {
	if (!_workosRedirectUri) {
		_workosRedirectUri = requireEnvironment('WORKOS_REDIRECT_URI')
	}
	return _workosRedirectUri
}

// Export getter for singleton WorkOS client
export function getWorkos(): WorkOS {
	if (!_workos) {
		_workos = new WorkOS(getWorkosApiKey(), workosSdkOptions())
	}
	return _workos
}

// Export getter for JWKS URL
export function getJwksUrl(): string {
	if (!_jwksUrl) {
		_jwksUrl = getWorkos().userManagement.getJwksUrl(getWorkosClientId())
	}
	return _jwksUrl
}
