import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'

import type { AgentConnection } from '@/hooks/stores/agentConnectionsStore'
import type { CodingAgent } from '@/integrations/desktop/diagnostics'

import { isVersionBelow, RECOMMENDED_CLAUDE_VERSION } from './agent-version'

export interface AgentReadyDetailsInput<Msg> {
	readonly agent: CodingAgent
	readonly connection: Extract<AgentConnection, { status: 'ready' }>
	readonly probeError: string | null
	readonly showInstallationAdvice: boolean
	readonly onDismissInstallationAdvice: () => Msg
}

// The React original returned a fragment, so this returns the list of siblings: `parent.children(AgentReadyDetails(h, {...}))`.
export const AgentReadyDetails = <Msg>(h: Html.H<Msg>, input: AgentReadyDetailsInput<Msg>) => {
	const { agent, connection, probeError, showInstallationAdvice, onDismissInstallationAdvice } = input
	const summary = `${connection.version} · ${connection.installationSource} · ${connection.path}`
	return [
		h.p.class('truncate text-xs').attr('title', summary).children(summary),
		agent === 'claude' && isVersionBelow(connection.version, RECOMMENDED_CLAUDE_VERSION)
			? h.p
					.class('text-xs text-amber-500')
					.children(
						`We recommend ${RECOMMENDED_CLAUDE_VERSION}+. Run `,
						h.code.class('bg-muted/60 px-1').children('claude update'),
						' to get the latest.',
					)
			: null,
		probeError ? h.p.class('text-xs text-destructive').children(`Could not recheck: ${probeError}`) : null,
		showInstallationAdvice
			? h.div.class('space-y-2 bg-muted/50 px-3 py-2 text-xs').children(
					h.p.children('This install works. The standalone Claude install usually receives updates sooner.'),
					h.div.class('flex items-center gap-2').children(
						Button(h, { type: 'button', variant: 'secondary', size: 'sm' })
							.on('click', () => onDismissInstallationAdvice())
							.children(`Keep ${connection.installationSource}`),
						h.span.children('Optional'),
					),
				)
			: null,
	]
}
