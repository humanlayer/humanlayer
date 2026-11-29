import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import type { AgentConnection } from '@/hooks/stores/agentConnectionsStore'

import { AgentPanel } from './AgentPanel.ui'

const draw = (changes: {
	connection?: AgentConnection | undefined
	isChecking?: boolean
	probeError?: string | null
}) =>
	Effect.runPromise(
		HtmlServer.renderToHtml(AgentPanel, {
			agent: 'claude',
			localHostId: null,
			connection: changes.connection,
			isChecking: changes.isChecking ?? false,
			probeError: changes.probeError ?? null,
			showInstallationAdvice: false,
		}),
	).then(({ html }) => html)

const ready: AgentConnection = {
	status: 'ready',
	agent: 'claude',
	path: '/usr/local/bin/claude',
	version: '9.0.0',
	installationSource: 'native',
	checkedAt: 0,
}

describe('AgentPanel', () => {
	it('invites an unchecked agent to be configured', async () => {
		const html = await draw({})
		expect(html).toContain('Add Claude Code so you can use it for sessions.')
		expect(html).toContain('Configure Claude Code')
		expect(html).toContain('Not configured')
	})

	it('shows a ready agent with its version and a re-check', async () => {
		const html = await draw({ connection: ready })
		expect(html).toContain('9.0.0 · native · /usr/local/bin/claude')
		expect(html).toContain('Check again')
		expect(html).toContain('Ready')
	})

	it('says it is checking and disables the action', async () => {
		const html = await draw({ isChecking: true })
		expect(html).toContain('Checking the version and asking Claude Code for a short response...')
		expect(html).toContain('Checking…')
		expect(html).toMatch(/<button[^>]*disabled/)
	})

	it('reports a probe error when nothing else is known', async () => {
		const html = await draw({ probeError: 'no host' })
		expect(html).toContain('Could not run the device check: no host')
	})
})
