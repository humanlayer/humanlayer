import { HtmlServer } from '@effect/ui/html'
import type { IntegrationCapabilities } from '@humanlayer/riptide-api-contract/api/integrations/get-capabilities'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { QueryClient } from '@tanstack/query-core'
import type { RegisteredRouter } from '@tanstack/react-router'
import type { useAuth } from '@workos-inc/authkit-react'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import type { RiptideApi } from '@/api/client'
import { ApiBridge, AuthBridge, QueryClientBridge, RouterBridge } from '@/effect-ui/bridge-keys'

import { IntegrationStatusBadge, IntegrationsSection } from './IntegrationsSection.ui'

const stageRouter = (search: Record<string, unknown>) => {
	const router = { state: { location: { pathname: '/settings', search }, matches: [] } }
	// SAFETY: the component reads only `state.location.search`, which the stand-in has.
	stageBridge(RouterBridge, router as unknown as RegisteredRouter)
}

const CAPABILITIES_KEY = ['integrations', 'getCapabilities']

// What the capabilities query has in the session cache when the page draws: an answer, a failed request (an older API
// without the procedure), or nothing yet.
const stageCapabilities = async (answer: IntegrationCapabilities | 'failed' | 'none') => {
	const queryClient = new QueryClient()
	if (answer === 'failed') {
		await queryClient.prefetchQuery({
			queryKey: CAPABILITIES_KEY,
			queryFn: () => Promise.reject(new Error('Not found')),
			retry: false,
		})
	} else if (answer !== 'none') {
		queryClient.setQueryData(CAPABILITIES_KEY, answer)
	}
	const api = {
		queryClient: {
			integrations: {
				getCapabilities: {
					queryOptions: (options: object) => ({
						...options,
						queryKey: CAPABILITIES_KEY,
						queryFn: () => Promise.resolve(answer),
					}),
				},
			},
		},
	}
	// SAFETY: the section's first render reads only `integrations.getCapabilities.queryOptions`, which the stand-in has.
	stageBridge(ApiBridge, api as unknown as RiptideApi)
	stageBridge(QueryClientBridge, queryClient)
	// SAFETY: the capabilities query reads only `organizationId`.
	stageBridge(AuthBridge, { organizationId: 'org_1' } as unknown as ReturnType<typeof useAuth>)
}

const draw = async () => (await Effect.runPromise(HtmlServer.renderToHtml(IntegrationsSection, {}))).html

it('says it is checking until the capabilities answer, and draws no card', async () => {
	stageRouter({})
	await stageCapabilities('none')
	const html = await draw()
	expect(html).toContain('aria-busy="true"')
	expect(html).toContain('Connect the tools your organization already uses.')
	expect(html).toContain('Checking which integrations are set up…')
	expect(html).not.toContain('Connect Jira')
})

it('draws the Jira, Linear and Slack blocks as disconnected before the statuses load', async () => {
	stageRouter({})
	// A failed capabilities request: every integration counts as set up, as before capabilities existed.
	await stageCapabilities('failed')
	const html = await draw()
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
	// Nothing true to say about email.
	expect(html).not.toContain('Not set up')
})

it('passes a GitHub handoff result from the URL to the card', async () => {
	stageRouter({ github_error: 'conflict' })
	await stageCapabilities('failed')
	const html = await draw()
	expect(html).toContain('Installation already connected')
})

it('replaces the cards of integrations this deployment has no keys for, and says how email is set up', async () => {
	stageRouter({})
	await stageCapabilities({
		slack: false,
		github: false,
		jira: false,
		linear: true,
		billing: false,
		email: { configured: true, fromAddress: 'notifications@acme.com' },
	})
	const html = await draw()
	expect(html).toContain('Jira is not set up on this deployment. Ask your administrator to add Jira app credentials.')
	expect(html).toContain(
		'GitHub is not set up on this deployment. Ask your administrator to add GitHub App credentials.',
	)
	expect(html).toContain(
		'Slack is not set up on this deployment. Ask your administrator to add Slack app credentials.',
	)
	expect(html).not.toContain('Connect Jira')
	expect(html).not.toContain('Loading GitHub connection')
	expect(html).toContain('Connect Linear')
	expect(html).toContain('Invites and notifications are sent from ')
	expect(html).toContain('notifications@acme.com')
	expect(html).toContain('Configured')
})

it('says when email is not set up on this deployment', async () => {
	stageRouter({})
	await stageCapabilities({
		slack: true,
		github: true,
		jira: true,
		linear: true,
		billing: true,
		email: { configured: false },
	})
	const html = await draw()
	expect(html).toContain(
		'Email is not set up on this deployment. Invites and notifications will not be sent until your administrator adds email credentials.',
	)
	expect(html).toContain('Connect Jira')
	expect(html).not.toContain('is not set up on this deployment. Ask your administrator')
})

it('draws the connected badge, or the disconnecting one while pending', async () => {
	const drawBadge = (isPending: boolean) =>
		Effect.runPromise(
			HtmlServer.renderToHtml(IntegrationStatusBadge, { isPending }).pipe(Effect.map(({ html }) => html)),
		)
	expect(await drawBadge(false)).toContain('Connected')
	expect(await drawBadge(true)).toContain('Disconnecting...')
})
