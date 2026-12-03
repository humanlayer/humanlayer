import type { Html } from '@effect/ui/html'
import type { RiptideClient } from '@humanlayer/riptide-api-contract/types/client'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card } from '@humanlayer/ui/components/card.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { CircleCheck, CircleX, Link, TriangleAlert } from 'lucide'

export type ConnectResultProvider = 'linear' | 'jira'

export type ConnectResultStatus = 'connected' | 'access_denied' | 'auth_failed' | 'invalid_link' | 'unavailable'

const PROVIDER_NAMES: ReadonlyMap<ConnectResultProvider, string> = new Map([
	['linear', 'Linear'],
	['jira', 'Jira'],
])

const copyFor = <Msg>(h: Html.H<Msg>, provider: ConnectResultProvider, status: ConnectResultStatus) => {
	const name = PROVIDER_NAMES.get(provider) ?? provider

	switch (status) {
		case 'connected':
			return {
				icon: Icon(h, 'CheckCircle2', CircleCheck, {
					class: 'mx-auto mb-4 h-12 w-12 text-[var(--terminal-success)]',
				}),
				heading: `${name} Connected`,
				body: `Your ${name} workspace is connected. You can now create tasks from ${name} issues.`,
			}
		case 'access_denied':
			return {
				icon: Icon(h, 'XCircle', CircleX, { class: 'mx-auto mb-4 h-12 w-12 text-muted-foreground' }),
				heading: `${name} Not Connected`,
				body: `You declined access on ${name}'s consent screen, so nothing was connected. You can start the connect again from settings whenever you're ready.`,
			}
		case 'auth_failed':
			return {
				icon: Icon(h, 'AlertTriangle', TriangleAlert, { class: 'mx-auto mb-4 h-12 w-12 text-destructive' }),
				heading: `${name} Connection Failed`,
				body: `We couldn't complete the handshake with ${name}. Nothing was changed. Try connecting again from settings.`,
			}
		case 'invalid_link':
			return {
				icon: Icon(h, 'LinkIcon', Link, { class: 'mx-auto mb-4 h-12 w-12 text-muted-foreground' }),
				heading: 'Link Expired',
				body: `This connect link has already been used or has expired. Start a new ${name} connect from settings.`,
			}
		case 'unavailable':
			return {
				icon: Icon(h, 'AlertTriangle', TriangleAlert, { class: 'mx-auto mb-4 h-12 w-12 text-destructive' }),
				heading: 'Something Went Wrong',
				body: `We couldn't finish connecting ${name} right now. Nothing was changed. Please try again in a moment.`,
			}
	}
}

// The full-page result screen of a provider OAuth round trip. `client` decides which button leads, in position and variant.
// `ConnectResultView(h, { provider, status, client, onBackToApp: () => msg })`; the caller places the returned builder.
export const ConnectResultView = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly provider: ConnectResultProvider
		readonly status: ConnectResultStatus
		readonly client: RiptideClient
		readonly onBackToApp: () => NoInfer<Msg> | undefined
	},
) => {
	const { icon, heading, body } = copyFor(h, input.provider, input.status)
	const desktopIsPrimary = input.client === 'native'

	const backToApp = Button(h, {
		variant: desktopIsPrimary ? 'default' : 'outline',
		class: 'w-full uppercase tracking-wider',
	})
		.key('back-to-app')
		.on('click', () => input.onBackToApp())
		.children('Back to HumanLayer')
	const backToSettings = Button(h, {
		variant: desktopIsPrimary ? 'outline' : 'default',
		class: 'w-full uppercase tracking-wider',
		element: h.a.attr('href', '/settings'),
	})
		.key('back-to-settings')
		.children('Back to settings')

	const buttons = desktopIsPrimary ? [backToApp, backToSettings] : [backToSettings, backToApp]

	return h.div
		.class('flex min-h-full items-center justify-center p-6')
		.children(
			Card(h, { class: 'w-full max-w-md border-border bg-background p-8 text-center shadow-none' }).children(
				icon,
				h.h2.class('mb-2 font-mono uppercase tracking-wider').children(heading),
				h.p.class('mb-6 text-sm leading-relaxed text-muted-foreground').children(body),
				h.div.class('space-y-2').children(...buttons),
			),
		)
}
