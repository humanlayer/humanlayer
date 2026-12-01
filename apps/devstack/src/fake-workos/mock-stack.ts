/**
 * Bring this worktree's dev stack up against the fake WorkOS, with no WorkOS credentials. LOCAL DEV ONLY.
 *
 *   bun apps/devstack/src/fake-workos/mock-stack.ts up      # fake WorkOS + env block + seed + API/sync/UI/daemon/Electron
 *   bun apps/devstack/src/fake-workos/mock-stack.ts down    # stop the tmux session (containers keep running)
 *   bun apps/devstack/src/fake-workos/mock-stack.ts env     # only (re)write the marked block in .env
 *
 * See ./README.md.
 */
import { generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

import {
	FAKE_ORGANIZATION,
	FAKE_USER,
	FAKE_WORKOS_API_KEY,
	FAKE_WORKOS_CLIENT_ID,
	FAKE_WORKOS_DEFAULT_PORT,
} from './identity'

const BLOCK_START = '# <fake-workos-mock-stack>'
const BLOCK_END = '# </fake-workos-mock-stack>'
const repoRoot = resolve(import.meta.dir, '../../../..')
const envPath = join(repoRoot, '.env')
const stateDirectory = join(homedir(), '.humanlayer', 'dev', 'fake-workos')
const fakePort = Number(process.env.FAKE_WORKOS_PORT ?? FAKE_WORKOS_DEFAULT_PORT)
const fakeHost = `127.0.0.1:${fakePort}`

// Docker through Colima needs its socket named; leave an explicit DOCKER_HOST alone.
const colimaSocket = join(homedir(), '.colima', 'default', 'docker.sock')
const childEnv = { ...process.env }
if (!childEnv.DOCKER_HOST && existsSync(colimaSocket)) childEnv.DOCKER_HOST = `unix://${colimaSocket}`
// Never leak a parent daemon's identity into the stack (see the test-it-locally skill).
delete childEnv.DAEMON_IDENTITY
delete childEnv.RIPTIDE_DAEMON_EXPECTED_IDENTITY

function run(command: string[], options: { quiet?: boolean; allowFailure?: boolean; env?: typeof childEnv } = {}) {
	const result = Bun.spawnSync(command, {
		cwd: repoRoot,
		env: options.env ?? childEnv,
		stdout: 'pipe',
		stderr: 'pipe',
	})
	const stdout = result.stdout.toString()
	if (!options.quiet) process.stdout.write(stdout)
	if (result.exitCode !== 0 && !options.allowFailure) {
		process.stderr.write(result.stderr.toString())
		throw new Error(`${command.join(' ')} exited with ${result.exitCode}`)
	}
	return { exitCode: result.exitCode, stdout }
}

type StackStatus = { id: string; ports: Record<string, number>; routes: Record<string, string> }

// Plain HTTP on the stack ports is the fallback for a machine where Caddy's local CA is not trusted (`caddy trust`).
// It is slow: HTTP/1.1 allows six connections per origin and the app holds more live sync subscriptions than that.
const plainHttp = process.argv.includes('--plain-http')

function stackStatus(): StackStatus {
	// An empty WORKOS_API_KEY keeps `status` from inspecting WorkOS resources, which fails while the fake is down.
	const { stdout } = run(['bun', '--bun', 'run', 'devstack', 'status', '--json'], {
		quiet: true,
		env: { ...childEnv, WORKOS_API_KEY: '' },
	})
	return JSON.parse(stdout.slice(stdout.indexOf('{'))) as StackStatus
}

/** The daemon signs its own identity with this pair; the API and the sync proxy verify it with the public half. */
function daemonKeyPair(): { privateKeyBase64: string; publicKeyBase64: string } {
	mkdirSync(stateDirectory, { recursive: true, mode: 0o700 })
	const privatePath = join(stateDirectory, 'daemon-private.pem')
	const publicPath = join(stateDirectory, 'daemon-public.pem')
	if (!existsSync(privatePath) || !existsSync(publicPath)) {
		const pair = generateKeyPairSync('rsa', { modulusLength: 2048 })
		writeFileSync(privatePath, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 })
		writeFileSync(publicPath, pair.publicKey.export({ type: 'spki', format: 'pem' }), { mode: 0o600 })
	}
	return {
		privateKeyBase64: readFileSync(privatePath).toString('base64'),
		publicKeyBase64: readFileSync(publicPath).toString('base64'),
	}
}

const PLACEHOLDER_NAMES = [
	'RESEND_API_KEY',
	'RESEND_FROM_EMAIL',
	'RESEND_PRODUCT_USERS_SEGMENT_ID',
	'RESEND_WEBHOOK_SECRET',
	'WORKOS_WEBHOOK_SECRET',
	'JIRA_CLIENT_ID',
	'JIRA_CLIENT_SECRET',
	'LINEAR_CLIENT_ID',
	'LINEAR_CLIENT_SECRET',
	'SLACK_CLIENT_ID',
	'SLACK_CLIENT_SECRET',
	'SLACK_APP_ID',
	'SLACK_SIGNING_SECRET',
	'GITHUB_APP_ID',
	'GITHUB_APP_CLIENT_ID',
	'GITHUB_APP_SLUG',
	'GITHUB_APP_WEBHOOK_SECRET',
	'STRIPE_SECRET_KEY',
	'STRIPE_WEBHOOK_SECRET',
] as const

/** The API imports GITHUB_APP_PRIVATE_KEY as a PKCS#8 key at startup, so the placeholder has to be a real key. */
function placeholderPrivateKeyPem(): string {
	const path = join(stateDirectory, 'github-app-placeholder.pem')
	if (!existsSync(path)) {
		const pair = generateKeyPairSync('rsa', { modulusLength: 2048 })
		writeFileSync(path, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 })
	}
	return readFileSync(path, 'utf8').trim()
}

function plainHttpOrigins(origin: { api: string; sync: string; app: string; minio: string }): string[] {
	if (!plainHttp) {
		return []
	}
	return [
		'# --- plain-HTTP origins on the stack ports, overriding the https://*.localhost routes above',
		`VITE_PUBLIC_RIPTIDE_API_ORIGIN=${origin.api}`,
		`RIPTIDE_API_ORIGIN=${origin.api}`,
		`RIPTIDE_DAEMON_API_ORIGIN=${origin.api}`,
		`VITE_PUBLIC_SYNC_ORIGIN=${origin.sync}`,
		`RIPTIDE_SYNC_ORIGIN=${origin.sync}`,
		`RIPTIDE_DAEMON_SYNC_ORIGIN=${origin.sync}`,
		`APP_ORIGIN=${origin.app}`,
		`RIPTIDE_APP_ORIGIN=${origin.app}`,
		`RIPTIDE_DAEMON_APP_ORIGIN=${origin.app}`,
		`RIPTIDE_ELECTRON_RENDERER_URL=${origin.app}/`,
		`S3_ARTIFACTS_ENDPOINT=${origin.minio}`,
	]
}

function envBlockLines(status: StackStatus): string[] {
	const port = (name: string) => {
		const value = status.ports[name]
		if (!value) throw new Error(`devstack status has no ${name} port; run devstack sync --compose first`)
		return value
	}
	const route = (name: string) => {
		const value = status.routes[name]
		if (!value) throw new Error(`devstack status has no ${name} route; run devstack sync --compose first`)
		return value
	}
	const api = plainHttp ? `http://127.0.0.1:${port('api')}` : route('api')
	const sync = plainHttp ? `http://127.0.0.1:${port('electricProxy')}` : route('sync')
	const app = plainHttp ? `http://127.0.0.1:${port('ui')}` : route('ui')
	const keys = daemonKeyPair()
	return [
		BLOCK_START,
		'# Written by apps/devstack/src/fake-workos/mock-stack.ts. LOCAL DEV ONLY: no value here is a real credential.',
		'# Delete this whole block to go back to real WorkOS and the https://*.localhost routes.',
		'# --- fake WorkOS',
		`WORKOS_API_KEY=${FAKE_WORKOS_API_KEY}`,
		`WORKOS_CLIENT_ID=${FAKE_WORKOS_CLIENT_ID}`,
		`VITE_PUBLIC_WORKOS_CLIENT_ID=${FAKE_WORKOS_CLIENT_ID}`,
		`WORKOS_REDIRECT_URI=${app}`,
		`WORKOS_API_HOSTNAME=${fakeHost}`,
		`VITE_PUBLIC_WORKOS_API_HOSTNAME=${fakeHost}`,
		`DEVSTACK_WORKOS_API_BASE_URL=http://${fakeHost}/user_management`,
		'# --- daemon dev identity (self-signed; RIPTIDE_DAEMON_ORGANIZATION_ID comes from the devstack block)',
		'RIPTIDE_DAEMON_LOAD_CREDS=true',
		`RIPTIDE_DAEMON_USER_ID=${FAKE_USER.id}`,
		`RIPTIDE_DAEMON_TOKEN_PRIVATE_KEY=${keys.privateKeyBase64}`,
		`RIPTIDE_DAEMON_TOKEN_PUBLIC_KEY=${keys.publicKeyBase64}`,
		...plainHttpOrigins({ api, sync, app, minio: `http://127.0.0.1:${port('minioApi')}` }),
		'# --- placeholders: the API refuses to start without these, and none of them reaches a real service',
		'IS_BILLING_ENFORCEMENT_ENABLED=false',
		...PLACEHOLDER_NAMES.map((name) => `${name}=fake_local_placeholder`),
		'STRIPE_PRICE_STARTER=price_fake_local_starter',
		'STRIPE_PRICE_PRO=price_fake_local_pro',
		`GITHUB_APP_PRIVATE_KEY="${placeholderPrivateKeyPem()}"`,
		BLOCK_END,
	]
}

function writeEnvBlock(status: StackStatus) {
	const existing = existsSync(envPath) ? readFileSync(envPath, 'utf8') : ''
	const start = existing.indexOf(BLOCK_START)
	const end = existing.indexOf(BLOCK_END)
	const withoutBlock =
		start !== -1 && end > start ? `${existing.slice(0, start)}${existing.slice(end + BLOCK_END.length)}` : existing
	// The block goes last: for a repeated name the last assignment wins, both for Bun's --env-file and `source .env`.
	writeFileSync(envPath, `${withoutBlock.trimEnd()}\n\n${envBlockLines(status).join('\n')}\n`)
	console.log(`Wrote the ${BLOCK_START} block to ${envPath}`)
}

async function waitFor(url: string, label: string, timeoutMs = 90_000) {
	const deadline = Date.now() + timeoutMs
	while (Date.now() < deadline) {
		try {
			const response = await fetch(url, { signal: AbortSignal.timeout(2_000) })
			if (response.ok) {
				console.log(`${label} is up (${url})`)
				return
			}
		} catch {
			// not up yet
		}
		await Bun.sleep(1_000)
	}
	throw new Error(`${label} did not answer at ${url} within ${timeoutMs / 1000}s`)
}

const tmux = (args: string[], options: { allowFailure?: boolean; quiet?: boolean } = {}) =>
	run(['tmux', ...args], options)

function down(session: string) {
	const killed = tmux(['kill-session', '-t', session], { allowFailure: true, quiet: true })
	console.log(killed.exitCode === 0 ? `Stopped tmux session ${session}` : `No tmux session ${session}`)
}

async function up() {
	const status = stackStatus()
	const session = `riptide-${status.id}`
	const logDirectory = join(homedir(), '.humanlayer', 'riptide', 'logs', status.id)
	mkdirSync(logDirectory, { recursive: true })
	writeEnvBlock(status)
	down(session)

	// The windows read .env themselves, so the parent environment only has to stay free of a daemon identity.
	const shell = (command: string) => `set -a; source .env; set +a; ${command}`
	tmux([
		'new-session',
		'-d',
		'-s',
		session,
		'-n',
		'fake-workos',
		'-c',
		repoRoot,
		shell(`bun apps/devstack/src/fake-workos/server.ts 2>&1 | tee ${join(logDirectory, 'fake-workos.log')}`),
	])
	for (const name of ['DAEMON_IDENTITY', 'RIPTIDE_DAEMON_EXPECTED_IDENTITY']) {
		tmux(['set-environment', '-u', '-t', session, name], { allowFailure: true, quiet: true })
	}
	await waitFor(`http://${fakeHost}/health`, 'Fake WorkOS')

	// Seed: the organization row whose ids the fake's tokens carry. Users are not stored in Postgres.
	const seedEnv = {
		...childEnv,
		WORKOS_API_KEY: FAKE_WORKOS_API_KEY,
		DEVSTACK_WORKOS_API_BASE_URL: `http://${fakeHost}/user_management`,
	}
	run(
		[
			...['bun', '--bun', 'run', 'devstack', 'set-local-org'],
			...['--workos-org-id', FAKE_ORGANIZATION.workosId],
			...['--name', FAKE_ORGANIZATION.name],
			...['--organization-id', FAKE_ORGANIZATION.internalId],
		],
		{ env: seedEnv },
	)
	run(['bun', '--bun', 'run', 'devstack', 'sync', '--compose', '--seed'], { env: seedEnv })

	const turbo = (...packages: string[]) =>
		`env -u DAEMON_IDENTITY -u RIPTIDE_DAEMON_EXPECTED_IDENTITY bun --bun turbo run dev ${packages
			.map((name) => `--filter @humanlayer/${name}`)
			.join(' ')} --env-mode=loose`
	const window = (name: string, command: string) =>
		tmux(['new-window', '-d', '-t', session, '-n', name, '-c', repoRoot, shell(command)])
	// The API gets its own window because it alone may see the fake Anthropic endpoint (task titles). These two
	// names must never reach .env: the daemon hands its environment to Claude Code, which would then use them.
	window(
		'api',
		`ANTHROPIC_API_KEY=fake_local_placeholder ANTHROPIC_BASE_URL=http://${fakeHost}/fake-anthropic/v1 ${turbo('riptide-api')} 2>&1 | tee ${join(logDirectory, 'mock-stack-api.log')}`,
	)
	window(
		'stack',
		`bun run caddy; ${turbo('riptide-ui', 'riptide-electron', 'riptide-electric-proxy', 'riptide-daemon')} 2>&1 | tee ${join(logDirectory, 'mock-stack.log')}`,
	)

	await waitFor(`http://127.0.0.1:${status.ports.api}/health`, 'API')
	await waitFor(`http://127.0.0.1:${status.ports.ui}/`, 'UI dev server')
	console.log(`
Mock stack is up in tmux session ${session} (windows: fake-workos, api, stack).
  App (also loaded by Electron): ${plainHttp ? `http://127.0.0.1:${status.ports.ui}` : status.routes.ui}/
  Signed in as ${FAKE_USER.email} in "${FAKE_ORGANIZATION.name}"
  Logs: ${logDirectory}/{fake-workos,mock-stack-api,mock-stack}.log
  Stop: bun apps/devstack/src/fake-workos/mock-stack.ts down`)
}

const command = process.argv[2] ?? 'up'
if (command === 'up') await up()
else if (command === 'down') down(`riptide-${stackStatus().id}`)
else if (command === 'env') writeEnvBlock(stackStatus())
else {
	console.error('Usage: bun apps/devstack/src/fake-workos/mock-stack.ts [up|down|env]')
	process.exit(1)
}
