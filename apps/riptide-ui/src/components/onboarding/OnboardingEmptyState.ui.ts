import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { ArrowRight } from 'lucide'

import { OnboardingChecklist } from './OnboardingChecklist.ui'

/**
 * The empty state of the tasks page before the first task: the heading, the onboarding checklist and a "Create first
 * task" button. Draw it as `OnboardingEmptyState(h, { onCreateTask: (projectId) => msg, onCreateWorkflowTask: (projectId) => msg })`.
 * The checklist's events and the button reach the callbacks as `onCreateTask(projectId?)` and
 * `onCreateWorkflowTask(projectId?)` did, so each returns the caller's message.
 */
export const OnboardingEmptyState = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly onCreateTask: (projectId?: string) => NoInfer<Msg> | undefined
		readonly onCreateWorkflowTask: (projectId?: string) => NoInfer<Msg> | undefined
	},
) =>
	h.div
		.class(
			'flex h-full min-h-0 justify-center overflow-auto bg-gradient-to-b from-accent/10 via-background to-background px-6 py-12',
		)
		.children(
			h.div.class('w-full max-w-2xl').children(
				h.div
					.class('mb-7 max-w-xl')
					.children(
						h.p
							.class('mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-primary')
							.children('Get set up'),
						h.h1
							.class('text-3xl font-semibold tracking-tight text-foreground')
							.children('Start with a working coding agent'),
						h.p
							.class('mt-3 text-sm leading-6 text-muted-foreground')
							.children(
								'We check this device before your first task, then keep the next steps close at hand.',
							),
					),
				OnboardingChecklist(h, {
					props: {},
					onEmit: {
						RequestedCreateTask: ({ projectId }) => input.onCreateTask(projectId),
						RequestedCreateWorkflowTask: ({ projectId }) => input.onCreateWorkflowTask(projectId),
					},
				}),
				h.div.class('mt-6 flex justify-end').children(
					Button(h, { size: 'sm' })
						.on('click', () => input.onCreateTask(undefined))
						.children('Create first task', Icon(h, 'ArrowRight', ArrowRight, { class: 'size-4' })),
				),
			),
		)
