import type { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { CircleSlash } from 'lucide'

import { integrationNotSetUpMessage } from '@/lib/integration-capabilities'

// Shown in place of the connect prompt when this deployment has no keys for an integration. It has no button:
// connecting cannot work until whoever runs the deployment adds the keys. `IntegrationNotSetUpNotice(h, { name })`.
export const IntegrationNotSetUpNotice = <Msg>(h: Html.H<Msg>, input: { readonly name: string }) =>
	h.div
		.class('rounded-lg border border-dashed border-muted-foreground/25 px-4 py-3')
		.children(
			h.div
				.class('flex items-start gap-3')
				.children(
					h.div
						.class('mt-0.5 rounded-md bg-muted p-2')
						.children(Icon(h, 'CircleSlash', CircleSlash, { class: 'size-4 text-muted-foreground' })),
					h.p
						.class('flex-1 pt-1.5 text-xs text-muted-foreground')
						.children(integrationNotSetUpMessage(input.name)),
				),
		)
