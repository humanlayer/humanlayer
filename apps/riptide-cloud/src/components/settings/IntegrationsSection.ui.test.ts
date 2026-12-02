import { HtmlServer } from '@effect/ui/html'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { RegisteredRouter } from '@tanstack/react-router'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { RouterBridge } from '@/effect-ui/bridge-keys'

import { IntegrationStatusBadge, IntegrationsSection } from './IntegrationsSection.ui'

const stageRouter = (search: Record<string, unknown>) => {
	const router = { state: { location: { pathname: '/settings', search }, matches: [] } }
	// SAFETY: the component reads only `state.location.search`, which the stand-in has.
	stageBridge(RouterBridge, router as unknown as RegisteredRouter)
}

it('draws the Jira, Linear and Slack blocks as disconnected before the statuses load', async () => {
	stageRouter({})
	const { html } = await Effect.runPromise(HtmlServer.renderToHtml(IntegrationsSection, {}))
	expect(html).toContain('Connect the tools your organization already uses.')
	expect(html).toContain('Connect your Jira Cloud instance to create tasks from Jira tickets.')
	expect(html).toContain('https://docs.humanlayer.com/guide/jira-integration')
	expect(html).toContain('Connect Jira')
	expect(html).toContain('Connect your Linear workspace to sync issue status and link artifacts.')
	expect(html).toContain('https://docs.humanlayer.com/guide/linear-integration')
	expect(html).toContain('Connect Linear')
	expect(html).toContain('Loading GitHub connection')
	expect(html).not.toContain('Enable Jira Integration')
	expect(html).not.toContain('Needs Reconnection')
})

it('passes a GitHub handoff result from the URL to the card', async () => {
	stageRouter({ github_error: 'conflict' })
	const { html } = await Effect.runPromise(HtmlServer.renderToHtml(IntegrationsSection, {}))
	expect(html).toContain('Installation already connected')
})

it('draws the connected badge, or the disconnecting one while pending', async () => {
	const draw = (isPending: boolean) =>
		Effect.runPromise(
			HtmlServer.renderToHtml(IntegrationStatusBadge, { isPending }).pipe(Effect.map(({ html }) => html)),
		)
	expect(await draw(false)).toContain('Connected')
	expect(await draw(true)).toContain('Disconnecting...')
})
