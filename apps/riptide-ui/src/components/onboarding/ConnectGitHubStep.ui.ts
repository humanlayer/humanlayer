import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Effect, Schema } from 'effect'

import { connectIntegration } from '@/hooks/useConnectIntegrationAction.ui'

const ConnectGitHubStepMessage = UiSchema.TaggedEnum({
	ClickedConnectGitHub: {},
})

const ConnectGitHub = Command.make('app/onboarding/ConnectGitHub', {}, () =>
	connectIntegration('github').pipe(Effect.as(Component.noop)),
)

// `ConnectGitHubStep(h, {})`: the GitHub step's body in the onboarding checklist.
export const ConnectGitHubStep = Html.component({
	name: 'ConnectGitHubStep',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: ConnectGitHubStepMessage,
}).make({
	init: () => ({}),
	update: {
		ClickedConnectGitHub: ($) => $.run(ConnectGitHub.make({})),
	},
	view: (h) =>
		h.div
			.class('space-y-3')
			.children(
				h.p.children(
					'Every session shows its pull request in the GitHub tab. Read review threads, send failing checks to the agent, and merge without leaving HumanLayer.',
				),
				h.div
					.class('flex flex-wrap items-center gap-3')
					.children(
						Button(h)
							.on('click', ConnectGitHubStepMessage.ClickedConnectGitHub())
							.children('Connect GitHub'),
						h.span.class('text-xs text-muted-foreground').children('about a minute · opens github.com'),
					),
			),
})
