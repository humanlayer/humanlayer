import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import { Check, Circle, X } from 'lucide'

import { hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { useAgentConnectionsStore } from '@/hooks/stores/agentConnectionsStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { dismissOnboarding } from '@/hooks/useDismissOnboardingAction.ui'

import type { ProjectOnboardingState } from './CreateFirstProjectStep.ui'
import { getOnboardingProgress, GitHubProgress } from './onboarding-progress'
import {
	collaborationOf,
	gitHubProgressStream,
	hasReadyAgentNow,
	initialProjectOnboarding,
	OnboardingChecklist,
	OnboardingSettings,
	projectOnboardingStream,
	sameOnboardingSettings,
	selectOnboardingSettings,
} from './OnboardingChecklist.ui'

const STEP_LABELS = {
	agent: 'Connect a coding agent',
	task: 'Run first task',
	workflow: 'Run a workflow',
	collaboration: 'Collaborate on a plan document',
	github: 'Connect GitHub',
} as const

export const SidebarOnboardingEvents = UiSchema.TaggedEnum({
	// `onCreateTask(projectId?)`.
	RequestedCreateTask: { projectId: Schema.optional(Schema.String) },
	// `onCreateWorkflowTask(projectId?)`.
	RequestedCreateWorkflowTask: { projectId: Schema.optional(Schema.String) },
})

const SidebarOnboardingMessage = UiSchema.TaggedEnum({
	ChangedExpectedScope: { expectedScope: Schema.NullOr(Schema.String) },
	ChangedHasReadyAgent: { hasReadyAgent: Schema.Boolean },
	ChangedOnboardingSettings: { settings: OnboardingSettings },
	ChangedProjectOnboarding: { state: opaque<ProjectOnboardingState>() },
	ChangedGitHubProgress: { github: GitHubProgress },
	ClickedOpenOnboarding: {},
	ClickedDismissOnboarding: {},
	RequestedCloseDialog: {},
	RequestedCreateTaskFromChecklist: { projectId: Schema.optional(Schema.String) },
	RequestedCreateWorkflowTaskFromChecklist: { projectId: Schema.optional(Schema.String) },
})

// `dismissOnboarding()` from `useDismissOnboardingAction`: it never fails.
const DismissOnboarding = Command.make('app/onboarding/DismissOnboarding', { args: {} }, () =>
	dismissOnboarding().pipe(Effect.as(Component.noop)),
)

/**
 * The compact onboarding card of the sidebar: the steps still to do, a dismiss button and, on click, the full checklist
 * in a dialog. Draw it as `SidebarOnboarding(h, { props: {}, onEmit: { RequestedCreateTask: ({ projectId }) => msg,
 * RequestedCreateWorkflowTask: ({ projectId }) => msg } })`. The dialog is drawn inside the card's element, as a
 * top-layer popup. Key it by the user and organization it belongs to, as the React caller did.
 */
export const SidebarOnboarding = Html.component({
	name: 'SidebarOnboarding',
	props: Schema.Struct({}),
	model: Schema.Struct({
		open: Schema.Boolean,
		expectedScope: Schema.NullOr(Schema.String),
		hasReadyAgent: Schema.Boolean,
		settings: OnboardingSettings,
		projectOnboarding: opaque<ProjectOnboardingState>(),
		github: GitHubProgress,
	}),
	message: SidebarOnboardingMessage,
	events: SidebarOnboardingEvents,
	restore: false,
}).make({
	init: () => ({
		open: false,
		expectedScope: useSettingsStore.getState()._serverSettingsRequestedScope,
		hasReadyAgent: hasReadyAgentNow(),
		settings: selectOnboardingSettings(useSettingsStore.getState()),
		projectOnboarding: initialProjectOnboarding(),
		github: 'hidden' as const,
	}),
	update: {
		ChangedExpectedScope: ($, { expectedScope }) => $.evolve({ expectedScope }),
		ChangedHasReadyAgent: ($, { hasReadyAgent }) => $.evolve({ hasReadyAgent }),
		ChangedOnboardingSettings: ($, { settings }) => $.evolve({ settings }),
		ChangedProjectOnboarding: ($, { state }) => $.evolve({ projectOnboarding: state }),
		ChangedGitHubProgress: ($, { github }) => $.evolve({ github }),
		ClickedOpenOnboarding: ($) => $.evolve({ open: true }),
		ClickedDismissOnboarding: ($) => $.run(DismissOnboarding.make({})),
		RequestedCloseDialog: ($) => $.evolve({ open: false }),
		RequestedCreateTaskFromChecklist: ($, { projectId }) =>
			$.evolve({ open: false }).emit(SidebarOnboardingEvents.RequestedCreateTask({ projectId })),
		RequestedCreateWorkflowTaskFromChecklist: ($, { projectId }) =>
			$.evolve({ open: false }).emit(SidebarOnboardingEvents.RequestedCreateWorkflowTask({ projectId })),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'expected-scope',
			zustandStream(useSettingsStore, (state) => state._serverSettingsRequestedScope).pipe(
				Stream.map((expectedScope) => SidebarOnboardingMessage.ChangedExpectedScope({ expectedScope })),
			),
		),
		Subscription.make(
			'has-ready-agent',
			zustandStream(useAgentConnectionsStore, (state) =>
				state.agentConnections.some((connection) => connection.status === 'ready'),
			).pipe(Stream.map((hasReadyAgent) => SidebarOnboardingMessage.ChangedHasReadyAgent({ hasReadyAgent }))),
		),
		Subscription.make(
			'onboarding-settings',
			zustandStream(useSettingsStore, selectOnboardingSettings).pipe(
				Stream.changesWith(sameOnboardingSettings),
				Stream.map((settings) => SidebarOnboardingMessage.ChangedOnboardingSettings({ settings })),
			),
		),
		Subscription.make(
			'project-onboarding',
			projectOnboardingStream().pipe(
				Stream.map((state) => SidebarOnboardingMessage.ChangedProjectOnboarding({ state })),
			),
		),
		Subscription.make(
			'github-progress',
			gitHubProgressStream().pipe(
				Stream.map((github) => SidebarOnboardingMessage.ChangedGitHubProgress({ github })),
			),
		),
		model.open &&
			Subscription.make(
				'scope',
				hotkeyScopeStream({ scope: HOTKEY_SCOPES.ONBOARDING_DIALOG, rootScopeDisabled: true }),
			),
	],
	view: (h, model) => {
		const progress = getOnboardingProgress({
			deviceSetupOnly: false,
			hasReadyAgent: model.hasReadyAgent,
			firstTaskCompletedAt: model.settings.firstTaskCompletedAt,
			firstStructuredWorkflowCompletedAt: model.settings.firstStructuredWorkflowCompletedAt,
			collaboration: collaborationOf(model.expectedScope, model.settings),
			github: model.github,
		})
		const steps: Array<{ id: string; label: string; complete: boolean }> = progress.steps.map((step) => ({
			...step,
			label: STEP_LABELS[step.id],
		}))
		if (model.projectOnboarding.enabled) {
			steps.splice(1, 0, {
				id: 'project',
				label: 'Create a project',
				complete: model.projectOnboarding.hasUsableProject,
			})
		}
		const remaining = steps.filter((step) => !step.complete).length

		return h.div.class('pb-2').children(
			h.div.class('flex items-center gap-2 px-3 pb-1 pt-2.5').children(
				h.button
					.attr('type', 'button')
					.class('flex flex-1 items-center gap-2 text-left')
					.on('click', SidebarOnboardingMessage.ClickedOpenOnboarding())
					.children(
						h.span
							.class('text-[10px] font-semibold uppercase tracking-[0.15em] text-accent')
							.children('Get set up'),
						h.span
							.class('bg-sidebar-accent px-1.5 text-[10px] tabular-nums text-muted-foreground')
							.children(String(remaining)),
					),
				Button(h, { variant: 'ghost', size: 'icon', class: 'size-7' })
					.attr('aria-label', 'Dismiss onboarding')
					.on('click', SidebarOnboardingMessage.ClickedDismissOnboarding())
					.children(Icon(h, 'X', X, { class: 'size-3' })),
			),
			h.button
				.attr('type', 'button')
				.class('w-full px-3 py-1 text-left hover:bg-sidebar-accent')
				.on('click', SidebarOnboardingMessage.ClickedOpenOnboarding())
				.children(
					steps.map((step) =>
						h.span
							.key(step.id)
							.class('flex items-center gap-2 py-0.5 text-xs text-sidebar-foreground/70')
							.children(
								step.complete
									? Icon(h, 'Check', Check, { class: 'size-3 text-[var(--terminal-success)]' })
									: Icon(h, 'Circle', Circle, { class: 'size-3' }),
								(step.complete ? h.span.class('line-through') : h.span).children(step.label),
							),
					),
				),
			// A top-layer popup: it adds no node while closed, and the card has no sibling rules that an open one could break.
			Dialog(h, {
				// Radix's DialogContent focuses its trigger on close, and this dialog has none: focus is left where it is.
				props: { open: model.open, finalFocus: false, initialFocus: false },
				onEmit: {
					RequestedOpen: () => undefined,
					RequestedClose: () => SidebarOnboardingMessage.RequestedCloseDialog(),
				},
				view: (dialog) =>
					DialogContent(h, dialog, {
						class: 'max-h-[85vh] overflow-y-auto sm:max-w-4xl',
						children: [
							DialogHeader(h).children(
								DialogTitle(h, dialog).children('Get set up'),
								DialogDescription(h, dialog).children(
									'Check this device and finish the first steps in HumanLayer.',
								),
							),
							OnboardingChecklist(h, {
								props: {},
								onEmit: {
									RequestedCreateTask: ({ projectId }) =>
										SidebarOnboardingMessage.RequestedCreateTaskFromChecklist({ projectId }),
									RequestedCreateWorkflowTask: ({ projectId }) =>
										SidebarOnboardingMessage.RequestedCreateWorkflowTaskFromChecklist({
											projectId,
										}),
								},
							}),
						],
					}) ?? h.text(''),
			}),
		)
	},
})
