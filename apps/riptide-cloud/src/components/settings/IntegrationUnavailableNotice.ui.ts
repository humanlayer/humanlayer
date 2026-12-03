import type { Html } from '@effect/ui/html'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Label } from '@humanlayer/ui/components/label.ui'

export type UnavailableIntegrationName = 'Slack' | 'GitHub' | 'Jira' | 'Linear'

const CREDENTIALS_LABEL: Record<UnavailableIntegrationName, string> = {
	Slack: 'Slack app credentials',
	GitHub: 'GitHub App credentials',
	Jira: 'Jira app credentials',
	Linear: 'Linear app credentials',
}

// Pure settings block for an integration this deployment has no keys for. It replaces the integration's card, so the
// page offers no Connect button that cannot work and starts no status polling for it.
// `IntegrationUnavailableNotice(h, { integration })`.
export const IntegrationUnavailableNotice = <Msg>(
	h: Html.H<Msg>,
	input: { readonly integration: UnavailableIntegrationName },
) =>
	h.div
		.class('space-y-3')
		.children(
			h.div
				.class('flex items-center gap-2')
				.children(
					Label(h, { class: 'text-sm font-medium' }).children(input.integration),
					Badge(h, { variant: 'outline' }).children('Not set up'),
				),
			h.p
				.class('text-sm text-muted-foreground')
				.children(
					`${input.integration} is not set up on this deployment. Ask your administrator to add ${CREDENTIALS_LABEL[input.integration]}.`,
				),
		)
