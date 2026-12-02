import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card } from '@humanlayer/ui/components/card.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Effect, Schema } from 'effect'
import { Building2 } from 'lucide'
import { toast } from 'sonner'

import { switchOrganization } from '@/hooks/useSwitchOrganization.ui'
import { captureException } from '@/integrations/sentry/sentry'

const SwitchOrganizationPromptMessage = UiSchema.TaggedEnum({
	ClickedSwitch: {},
	FailedSwitch: {},
})

const SwitchToOrganization = Command.make(
	'cloud/switch-organization-prompt/SwitchToOrganization',
	{ args: { workosOrganizationId: Schema.String } },
	({ workosOrganizationId }) =>
		switchOrganization({ organizationId: workosOrganizationId }).pipe(
			Effect.tapError(({ cause: error }) =>
				Effect.logError('Failed to switch org:', error).pipe(
					Effect.andThen(
						Effect.sync(() => {
							captureException(
								error instanceof Error ? error : new Error('Failed to switch organization'),
								{ action: 'switchOrganization', workosOrganizationId },
							)
							toast.error('Failed to switch organization')
						}),
					),
				),
			),
			// A switch that worked leaves the button disabled: the page changes under it.
			Effect.match({
				onSuccess: () => Component.noop,
				onFailure: () => SwitchOrganizationPromptMessage.FailedSwitch(),
			}),
		),
)

// The prompt to move to the artifact's organization:
// `SwitchOrganizationPrompt(h, { props: { workosOrganizationId, organizationName }, key? })`.
export const SwitchOrganizationPrompt = Html.component({
	name: 'SwitchOrganizationPrompt',
	props: Schema.Struct({ workosOrganizationId: Schema.String, organizationName: Schema.String }),
	model: Schema.Struct({ switching: Schema.Boolean }),
	message: SwitchOrganizationPromptMessage,
}).make({
	init: () => ({ switching: false }),
	update: {
		ClickedSwitch: ($) =>
			$.evolve({ switching: true }).run(
				SwitchToOrganization.make({ workosOrganizationId: $.props.workosOrganizationId }),
			),
		FailedSwitch: ($) => $.evolve({ switching: false }),
	},
	view: (h, model) =>
		h.div.class('flex items-center justify-center h-full p-6').children(
			Card(h, { class: 'p-8 text-center max-w-md mx-auto' }).children(
				Icon(h, 'Building2', Building2, { class: 'h-12 w-12 mx-auto text-muted-foreground mb-4' }),
				h.h2.class('font-mono uppercase tracking-wider mb-2').children('Switch Organization'),
				h.p
					.class('text-sm text-muted-foreground mb-6')
					.children(
						'This artifact lives in ',
						h.span.class('text-foreground font-medium').children(h.props.organizationName),
						'. Switch to that organization to view it.',
					),
				Button(h, { class: 'w-full' })
					.on('click', SwitchOrganizationPromptMessage.ClickedSwitch())
					.disabled(model.switching)
					.children(model.switching ? 'Switching…' : `Switch to ${h.props.organizationName}`),
			),
		),
})
