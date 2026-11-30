import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { dismissOnboarding } from '@/hooks/useDismissOnboardingAction.ui'

import { WiredOtherHostsSignIn } from './agent-sign-in/WiredOtherHostsSignIn.ui'
import { WiredThisComputerSignIn } from './agent-sign-in/WiredThisComputerSignIn.ui'

const AgentSignInSettingsSectionMessage = UiSchema.TaggedEnum({
	ChangedOnboardingDismissedAt: { dismissedAt: Schema.NullOr(Schema.Number) },
	ClickedShowInSidebar: {},
})

// `dismissOnboarding(false)`: reopens the checklist without resetting its milestones.
const ShowOnboardingInSidebar = Command.make('app/settings/ShowOnboardingInSidebar', {}, () =>
	dismissOnboarding(false).pipe(Effect.as(Component.noop)),
)

/** The "Agent sign-in" settings page. Draw it as `AgentSignInSettingsSection(h, { props: {} })`. */
export const AgentSignInSettingsSection = Html.component({
	name: 'AgentSignInSettingsSection',
	props: Schema.Struct({}),
	model: Schema.Struct({ dismissedAt: Schema.NullOr(Schema.Number) }),
	message: AgentSignInSettingsSectionMessage,
	restore: false,
}).make({
	init: () => ({ dismissedAt: useSettingsStore.getState().onboardingDismissedAt }),
	update: {
		ChangedOnboardingDismissedAt: ($, { dismissedAt }) => $.evolve({ dismissedAt }),
		ClickedShowInSidebar: ($) => $.run(ShowOnboardingInSidebar.make({})),
	},
	subscriptions: () => [
		Subscription.make(
			'onboarding-dismissed-at',
			zustandStream(useSettingsStore, (state) => state.onboardingDismissedAt).pipe(
				Stream.map((dismissedAt) =>
					AgentSignInSettingsSectionMessage.ChangedOnboardingDismissedAt({ dismissedAt }),
				),
			),
		),
	],
	view: (h, model) =>
		h.div
			.class('space-y-8')
			.children(
				h.p
					.class('text-sm leading-6 text-muted-foreground')
					.children(
						"Each host signs in to Claude and ChatGPT on its own and keeps the credentials. Sessions on a host use that host's sign-in.",
					),
				WiredThisComputerSignIn(h, { props: {} }),
				WiredOtherHostsSignIn(h, { props: {} }),
				model.dismissedAt !== null
					? h.div
							.class('flex items-center justify-between gap-4 bg-foreground/[0.035] px-4 py-3')
							.children(
								h.div.children(
									h.h2.class('text-sm font-medium').children('Onboarding checklist'),
									h.p
										.class('text-xs text-muted-foreground')
										.children('You dismissed it from the sidebar.'),
								),
								Button(h, { variant: 'secondary', size: 'sm' })
									.on('click', AgentSignInSettingsSectionMessage.ClickedShowInSidebar())
									.children('Show in sidebar'),
							)
					: null,
			),
})
