import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ProjectV2 } from '@humanlayer/riptide-api-contract/api/projects-v2/schemas'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Queue, Schema, Stream } from 'effect'

import { navigate } from '@/effect-ui/router.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

import { ProjectCreatorWired } from './ProjectCreatorWired.ui'
import { projectCreateHotkeys } from './useProjectCreateHotkeys.ui'

export const ProjectCreatePageProps = Schema.Struct({ onboarding: Schema.optional(Schema.Boolean) })

// What `onCreated` of the creator reaches: it is called from the creator's own Command, outside any update, so it can only
// hand the project to the Subscription that is listening here.
interface CreatedRelay {
	push: ((project: ProjectV2) => void) | null
}

const ProjectCreatePageMessage = UiSchema.TaggedEnum({
	ChangedProjectsV2Enabled: { enabled: Schema.Boolean },
	ChangedCreatorSubmitting: { submitting: Schema.Boolean },
	RequestedCancelCreator: {},
	PressedBackHotkey: {},
	PressedSubmitHotkey: {},
	CreatedProject: { project: opaque<ProjectV2>() },
})
const Msg = ProjectCreatePageMessage
type Message = typeof ProjectCreatePageMessage.Type

const createdProjects = (relay: CreatedRelay): Stream.Stream<Message> =>
	Stream.callback<Message>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				relay.push = (project) => {
					Queue.offerUnsafe(queue, Msg.CreatedProject({ project }))
				}
			}),
			() =>
				Effect.sync(() => {
					relay.push = null
				}),
		),
	)

const GoBackToProjects = Command.make('app/projects/GoBackToProjects', {}, () =>
	navigate({ to: '/settings/projects', replace: true }).pipe(Effect.as(Component.noop)),
)

const OpenNewTaskForProject = Command.make(
	'app/projects/OpenNewTaskForProject',
	{ args: { projectId: Schema.String } },
	({ projectId }) =>
		navigate({
			to: '/tasks/new',
			search: { workflow: 'freeform', projectId },
			replace: true,
		}).pipe(Effect.as(Component.noop)),
)

// The create-project route's page. Draw it as `ProjectCreatePage(h, { props: { onboarding } })`.
export const ProjectCreatePage = Html.component({
	name: 'ProjectCreatePage',
	props: ProjectCreatePageProps,
	model: Schema.Struct({
		enabled: Schema.Boolean,
		submitting: Schema.Boolean,
		// `formRef.current?.requestSubmit()`: the creator submits its form each time this number grows.
		submitRequests: Schema.Number,
		relay: opaque<CreatedRelay>(),
	}),
	message: ProjectCreatePageMessage,
	restore: false,
}).make({
	init: () => ({
		enabled: useSettingsStore.getState().projectsV2Enabled,
		submitting: false,
		submitRequests: 0,
		relay: { push: null },
	}),
	update: {
		ChangedProjectsV2Enabled: ($, { enabled }) => $.evolve({ enabled }),
		ChangedCreatorSubmitting: ($, { submitting }) => $.evolve({ submitting }),
		RequestedCancelCreator: ($) => $.run(GoBackToProjects.make()),
		PressedBackHotkey: ($) => $.run(GoBackToProjects.make()),
		PressedSubmitHotkey: ($) => ($.model.enabled ? $.evolve({ submitRequests: (count) => count + 1 }) : $.model),
		CreatedProject: ($, { project }) =>
			$.props.onboarding
				? $.run(OpenNewTaskForProject.make({ projectId: project.id }))
				: $.run(GoBackToProjects.make()),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'projects-v2-enabled',
			zustandStream(useSettingsStore, (state) => state.projectsV2Enabled).pipe(
				Stream.map((enabled) => Msg.ChangedProjectsV2Enabled({ enabled })),
			),
		),
		Subscription.make('created-project', createdProjects(model.relay)),
		...projectCreateHotkeys<Message>({
			enabled: !model.submitting,
			onBack: Msg.PressedBackHotkey(),
			onSubmit: Msg.PressedSubmitHotkey(),
		}),
	],
	view: (h, model) => {
		if (!model.enabled) {
			return h.p
				.class('text-sm text-muted-foreground')
				.children('Enable Projects V2 in Experiments to create projects.')
		}

		return h.div.class('space-y-4').children(
			h.p
				.class('text-sm leading-relaxed text-muted-foreground')
				.children(
					'A project groups repositories and their setup instructions. Each task starts in its own workspace, created from this project.',
				),
			ProjectCreatorWired(h, {
				props: { onCreated: (project) => model.relay.push?.(project), submitRequests: model.submitRequests },
				onEmit: {
					RequestedCancel: () => Msg.RequestedCancelCreator(),
					ChangedSubmitting: ({ submitting }) => Msg.ChangedCreatorSubmitting({ submitting }),
				},
			}),
		)
	},
})
