/**
 * Fake WorkOS for local development without WorkOS credentials. LOCAL DEV ONLY: it signs a token for anyone who
 * asks, so it must never be reachable from anything but this machine (it binds 127.0.0.1).
 *
 *   bun apps/devstack/src/fake-workos/server.ts
 *
 * See ./README.md for the endpoints and the env switches that point the stack at it.
 */
import { createPrivateKey, createPublicKey, createSign, generateKeyPairSync, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import {
	FAKE_MEMBERSHIP,
	FAKE_ORGANIZATION,
	FAKE_USER,
	FAKE_WORKOS_CLIENT_ID,
	FAKE_WORKOS_DEFAULT_PORT,
} from './identity'

const port = Number(process.env.FAKE_WORKOS_PORT ?? FAKE_WORKOS_DEFAULT_PORT)
const stateDirectory = process.env.FAKE_WORKOS_STATE_DIR ?? join(homedir(), '.humanlayer', 'dev', 'fake-workos')
const signingKeyPath = join(stateDirectory, 'signing-key.pem')
const resourcesPath = join(stateDirectory, 'authkit-resources.json')
const accessTokenLifetimeSeconds = Number(process.env.FAKE_WORKOS_ACCESS_TOKEN_TTL_SECONDS ?? 900)
const origin = `http://127.0.0.1:${port}`
const epoch = '2025-01-01T00:00:00.000Z'

mkdirSync(stateDirectory, { recursive: true, mode: 0o700 })

// --- signing key -----------------------------------------------------------------------------------------------

function loadOrCreateSigningKeyPem(): string {
	if (existsSync(signingKeyPath)) return readFileSync(signingKeyPath, 'utf8')
	const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
	const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
	writeFileSync(signingKeyPath, pem, { mode: 0o600 })
	return pem
}

const privateKey = createPrivateKey(loadOrCreateSigningKeyPem())
const publicJwk = createPublicKey(privateKey).export({ format: 'jwk' })
const keyId = `fake_workos_${String(publicJwk.n).slice(0, 12)}`
const jwks = { keys: [{ ...publicJwk, kid: keyId, alg: 'RS256', use: 'sig' }] }

const base64url = (value: string | Buffer) => Buffer.from(value).toString('base64url')

function signAccessToken(clientId: string, sessionId: string): string {
	const now = Math.floor(Date.now() / 1000)
	const header = { alg: 'RS256', typ: 'JWT', kid: keyId }
	const claims = {
		iss: `${origin}/user_management/${clientId}`,
		aud: clientId,
		sub: FAKE_USER.id,
		sid: sessionId,
		jti: randomUUID(),
		org_id: FAKE_ORGANIZATION.workosId,
		internal_org_id: FAKE_ORGANIZATION.internalId,
		role: FAKE_MEMBERSHIP.roleSlug,
		roles: [FAKE_MEMBERSHIP.roleSlug],
		permissions: [],
		entitlements: [],
		feature_flags: [],
		iat: now,
		exp: now + accessTokenLifetimeSeconds,
	}
	const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`
	const signature = createSign('RSA-SHA256').update(signingInput).sign(privateKey)
	return `${signingInput}.${base64url(signature)}`
}

// --- fixed resources, in the snake_case wire shapes the SDK deserializers read -----------------------------------

const user = {
	object: 'user',
	id: FAKE_USER.id,
	email: FAKE_USER.email,
	email_verified: true,
	first_name: FAKE_USER.firstName,
	last_name: FAKE_USER.lastName,
	profile_picture_url: null,
	last_sign_in_at: epoch,
	locale: 'en-US',
	external_id: null,
	metadata: {},
	created_at: epoch,
	updated_at: epoch,
}

const organization = {
	object: 'organization',
	id: FAKE_ORGANIZATION.workosId,
	name: FAKE_ORGANIZATION.name,
	allow_profiles_outside_organization: false,
	domains: [],
	external_id: FAKE_ORGANIZATION.internalId,
	metadata: {},
	created_at: epoch,
	updated_at: epoch,
}

const membership = {
	object: 'organization_membership',
	id: FAKE_MEMBERSHIP.id,
	user_id: FAKE_USER.id,
	organization_id: FAKE_ORGANIZATION.workosId,
	organization_name: FAKE_ORGANIZATION.name,
	status: 'active',
	directory_managed: false,
	role: { slug: FAKE_MEMBERSHIP.roleSlug },
	roles: [{ slug: FAKE_MEMBERSHIP.roleSlug }],
	custom_attributes: {},
	created_at: epoch,
	updated_at: epoch,
}

const list = (data: readonly unknown[]) => ({
	object: 'list',
	data,
	list_metadata: { before: null, after: null },
})

// --- the two devstack resource collections (`devstack sync` registers redirect URIs and CORS origins) ----------

const RESOURCE_FIELDS = { redirect_uris: 'uri', cors_origins: 'origin' } as const
type ResourceCollection = keyof typeof RESOURCE_FIELDS
type StoredResources = Record<ResourceCollection, Array<{ id: string; value: string }>>

function readResources(): StoredResources {
	try {
		return JSON.parse(readFileSync(resourcesPath, 'utf8')) as StoredResources
	} catch {
		return { redirect_uris: [], cors_origins: [] }
	}
}

const resources = readResources()

async function handleResources(request: Request, collection: ResourceCollection): Promise<Response> {
	const field = RESOURCE_FIELDS[collection]
	if (request.method === 'GET') {
		return Response.json(list(resources[collection].map((entry) => ({ id: entry.id, [field]: entry.value }))))
	}
	if (request.method === 'POST') {
		const body = (await request.json()) as Record<string, unknown>
		const value = body[field]
		if (typeof value !== 'string') return errorResponse(422, 'invalid_request', `${field} must be a string`)
		const entry = { id: `${collection}_${randomUUID()}`, value }
		resources[collection].push(entry)
		writeFileSync(resourcesPath, JSON.stringify(resources, null, 2))
		return Response.json({ id: entry.id, [field]: entry.value }, { status: 201 })
	}
	return errorResponse(405, 'method_not_allowed', 'API deletion is not supported')
}

// --- http ------------------------------------------------------------------------------------------------------

function errorResponse(status: number, code: string, message: string): Response {
	return Response.json({ code, error: code, error_description: message, message }, { status })
}

const notFound = (what: string) => errorResponse(404, 'entity_not_found', `${what} not found in the fake WorkOS`)

function authenticationResponse(clientId: string) {
	return {
		user,
		organization_id: FAKE_ORGANIZATION.workosId,
		access_token: signAccessToken(clientId, `session_${randomUUID()}`),
		refresh_token: `fake_refresh_${randomUUID()}`,
		authentication_method: 'Password',
	}
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
	const text = await request.text()
	if (!text) return {}
	try {
		return JSON.parse(text) as Record<string, unknown>
	} catch {
		return Object.fromEntries(new URLSearchParams(text))
	}
}

const unimplemented = new Map<string, number>()

/** A canned Anthropic Messages response whose only content is `{ title }`, cut from the prompt's description. */
function fakeAnthropicMessage(body: Record<string, unknown>) {
	const messages = Array.isArray(body.messages) ? (body.messages as Array<{ content?: unknown }>) : []
	const last = messages.at(-1)?.content
	const prompt =
		typeof last === 'string'
			? last
			: Array.isArray(last)
				? last.map((part: { text?: string }) => part.text ?? '').join(' ')
				: ''
	const description = prompt.split('---')[1] ?? prompt
	const words = description
		.replace(/[^\p{L}\p{N}\s-]/gu, ' ')
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 6)
	const title = words.map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`).join(' ') || 'Untitled Task'
	const tools = Array.isArray(body.tools) ? (body.tools as Array<{ name?: string }>) : []
	const jsonTool = tools.find((tool) => tool.name === 'json')
	return {
		id: `msg_fake_${randomUUID()}`,
		type: 'message',
		role: 'assistant',
		model: typeof body.model === 'string' ? body.model : 'fake',
		content: jsonTool
			? [{ type: 'tool_use', id: `toolu_fake_${randomUUID()}`, name: 'json', input: { title } }]
			: [{ type: 'text', text: JSON.stringify({ title }) }],
		stop_reason: jsonTool ? 'tool_use' : 'end_turn',
		stop_sequence: null,
		usage: { input_tokens: 1, output_tokens: 1 },
	}
}

async function route(request: Request, url: URL): Promise<Response> {
	const { pathname, searchParams } = url
	const method = request.method
	const segments = pathname.split('/').filter(Boolean)

	if (pathname === '/health') return Response.json({ status: 'ok', fake: 'workos' })
	if (pathname === '/__fake/unimplemented') return Response.json(Object.fromEntries(unimplemented))

	// JWKS, for any client id.
	if (method === 'GET' && segments[0] === 'sso' && segments[1] === 'jwks') return Response.json(jwks)

	// AuthKit browser flow: no login page, straight back to the app with a code.
	if (method === 'GET' && pathname === '/user_management/authorize') {
		const redirectUri = searchParams.get('redirect_uri')
		if (!redirectUri) return errorResponse(422, 'invalid_request', 'redirect_uri is required')
		const target = new URL(redirectUri)
		target.searchParams.set('code', `fake_code_${randomUUID()}`)
		const state = searchParams.get('state')
		if (state) target.searchParams.set('state', state)
		return Response.redirect(target.toString(), 302)
	}

	if (method === 'POST' && pathname === '/user_management/authenticate') {
		const body = await readBody(request)
		const clientId = typeof body.client_id === 'string' ? body.client_id : FAKE_WORKOS_CLIENT_ID
		if (body.grant_type === 'authorization_code') {
			if (typeof body.code !== 'string' || !body.code) {
				return errorResponse(400, 'invalid_grant', 'code is required')
			}
			return Response.json(authenticationResponse(clientId))
		}
		if (body.grant_type === 'refresh_token') {
			if (typeof body.refresh_token !== 'string' || !body.refresh_token) {
				return errorResponse(400, 'invalid_grant', 'refresh_token is required')
			}
			if (body.organization_id && body.organization_id !== FAKE_ORGANIZATION.workosId) {
				return errorResponse(400, 'invalid_grant', 'The fake user belongs to one organization only')
			}
			return Response.json(authenticationResponse(clientId))
		}
		return errorResponse(501, 'not_implemented', `grant_type ${String(body.grant_type)} is not faked`)
	}

	if (method === 'GET' && pathname === '/user_management/sessions/logout') {
		const returnTo = searchParams.get('return_to')
		if (returnTo) return Response.redirect(returnTo, 302)
		return new Response('Signed out of the fake WorkOS. Close this tab.', { status: 200 })
	}

	// Server-side SDK reads.
	if (method === 'GET' && pathname === '/user_management/users') {
		const email = searchParams.get('email')
		const organizationId = searchParams.get('organization_id')
		const matches = (!email || email === user.email) && (!organizationId || organizationId === organization.id)
		return Response.json(list(matches ? [user] : []))
	}
	if (method === 'GET' && segments.length === 3 && pathname.startsWith('/user_management/users/')) {
		return segments[2] === user.id ? Response.json(user) : notFound(`User ${segments[2]}`)
	}
	if (method === 'GET' && pathname === '/user_management/organization_memberships') {
		const userId = searchParams.get('user_id')
		const organizationId = searchParams.get('organization_id')
		const statuses = searchParams.get('statuses')?.split(',')
		const matches =
			(!userId || userId === user.id) &&
			(!organizationId || organizationId === organization.id) &&
			(!statuses || statuses.includes(membership.status))
		return Response.json(list(matches ? [membership] : []))
	}
	if (
		method === 'GET' &&
		segments.length === 3 &&
		pathname.startsWith('/user_management/organization_memberships/')
	) {
		return segments[2] === membership.id ? Response.json(membership) : notFound(`Membership ${segments[2]}`)
	}
	if (method === 'GET' && pathname === '/user_management/invitations') return Response.json(list([]))
	if (method === 'GET' && pathname === '/organizations') return Response.json(list([organization]))
	if (method === 'GET' && segments[0] === 'organizations' && segments[1] === 'external_id' && segments[2]) {
		return segments[2] === organization.external_id
			? Response.json(organization)
			: notFound(`Organization with external id ${segments[2]}`)
	}
	if (method === 'GET' && segments[0] === 'organizations' && segments.length === 2) {
		return segments[1] === organization.id ? Response.json(organization) : notFound(`Organization ${segments[1]}`)
	}
	// Per-user API keys (personal access tokens): none exist, and none validate.
	if (method === 'GET' && /^\/user_management\/users\/[^/]+\/api_keys$/.test(pathname)) {
		return Response.json(list([]))
	}
	if (method === 'POST' && pathname === '/api_keys/validations') return Response.json({ api_key: null })

	// `devstack sync` resource registration; both the real path prefix and the test fixture's prefix.
	if (
		(segments[0] === 'user_management' || segments[0] === 'authkit') &&
		segments[1] &&
		segments[1] in RESOURCE_FIELDS
	) {
		return handleResources(request, segments[1] as ResourceCollection)
	}

	// Not WorkOS: the launcher cannot create a task until the API has generated a title for it, and that is an
	// Anthropic Messages call. mock-stack.ts points only the API process here (ANTHROPIC_BASE_URL).
	if (method === 'POST' && pathname === '/fake-anthropic/v1/messages') {
		return Response.json(fakeAnthropicMessage(await readBody(request)))
	}

	const key = `${method} ${pathname}`
	unimplemented.set(key, (unimplemented.get(key) ?? 0) + 1)
	console.warn(`[fake-workos] 501 NOT IMPLEMENTED ${key}`)
	return errorResponse(501, 'not_implemented', `The fake WorkOS does not implement ${key}`)
}

function withCors(request: Request, response: Response): Response {
	const headers = new Headers(response.headers)
	headers.set('Access-Control-Allow-Origin', request.headers.get('origin') ?? '*')
	headers.set('Access-Control-Allow-Credentials', 'true')
	headers.set('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS')
	headers.set(
		'Access-Control-Allow-Headers',
		request.headers.get('access-control-request-headers') ?? 'authorization,content-type',
	)
	headers.set('Vary', 'Origin')
	return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

const server = Bun.serve({
	hostname: '127.0.0.1',
	port,
	async fetch(request) {
		const url = new URL(request.url)
		if (request.method === 'OPTIONS') return withCors(request, new Response(null, { status: 204 }))
		let response: Response
		try {
			response = await route(request, url)
		} catch (error) {
			console.error(`[fake-workos] ${request.method} ${url.pathname} failed`, error)
			response = errorResponse(500, 'server_error', error instanceof Error ? error.message : String(error))
		}
		if (url.pathname !== '/health') {
			console.log(
				`[fake-workos] ${request.method} ${url.pathname}${url.search ? '?…' : ''} -> ${response.status}`,
			)
		}
		return withCors(request, response)
	},
})

console.log(`[fake-workos] listening on ${server.url} (state in ${stateDirectory})`)
console.log(`[fake-workos] user ${FAKE_USER.id} <${FAKE_USER.email}>, organization ${FAKE_ORGANIZATION.workosId}`)
