import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ProjectV2 } from '@humanlayer/riptide-api-contract/api/projects-v2/schemas'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Queue, Schema, Stream } from 'effect'

import { ProjectCreatorWired } from '@/components/projects/ProjectCreatorWired.ui'

export const CreateProjectDialogProps = Schema.Struct({ open: Schema.Boolean })

// `onOpenChange(false)` and `onCreated(project)`. A created project is reported first, then the close is requested.
export const CreateProjectDialogEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
	Created: { project: opaque<ProjectV2>() },
})

// What `onCreated` of the creator reaches: it is called from the creator's own Command, outside any update, so it can only
// hand the project to the Subscription that is listening here.
interface CreatedRelay {
	push: ((project: ProjectV2) => void) | null
}

const CreateProjectDialogMessage = UiSchema.TaggedEnum({
	ChangedSubmitting: { submitting: Schema.Boolean },
	RequestedCloseDialog: {},
	RequestedCancelCreator: {},
	CreatedProject: { project: opaque<ProjectV2>() },
})
type Message = typeof CreateProjectDialogMessage.Type

const createdProjects = (relay: CreatedRelay): Stream.Stream<Message> =>
	Stream.callback<Message>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				relay.push = (project) => {
					Queue.offerUnsafe(queue, CreateProjectDialogMessage.CreatedProject({ project }))
				}
			}),
			() =>
				Effect.sync(() => {
					relay.push = null
				}),
		),
	)

/**
 * Keeps project creation over Launcher V3 so the task draft is never replaced by a settings navigation.
 * Draw it as `CreateProjectDialog(h, { props: { open }, onEmit: { RequestedClose: () => msg, Created: ({ project }) => msg } })`.
 * The creator's repository picker needs no portal container: its popup is drawn in the top layer.
 */
export const CreateProjectDialog = Html.component({
	name: 'CreateProjectDialog',
	props: CreateProjectDialogProps,
	model: Schema.Struct({
		submitting: Schema.Boolean,
		relay: opaque<CreatedRelay>(),
	}),
	message: CreateProjectDialogMessage,
	events: CreateProjectDialogEvents,
	restore: false,
}).make({
	init: () => ({ submitting: false, relay: { push: null } }),
	update: {
		ChangedSubmitting: ($, { submitting }) => $.evolve({ submitting }),
		RequestedCloseDialog: ($) =>
			$.model.submitting ? $.model : $.emit(CreateProjectDialogEvents.RequestedClose()),
		RequestedCancelCreator: ($) =>
			$.model.submitting ? $.model : $.emit(CreateProjectDialogEvents.RequestedClose()),
		CreatedProject: ($, { project }) =>
			$.emit(CreateProjectDialogEvents.Created({ project }), CreateProjectDialogEvents.RequestedClose()),
	},
	subscriptions: ({ model }) => [Subscription.make('created-project', createdProjects(model.relay))],
	view: (h, model) =>
		Dialog(h, {
			props: { open: h.props.open },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => CreateProjectDialogMessage.RequestedCloseDialog(),
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					class: 'flex h-[85vh] max-h-[85vh] flex-col overflow-hidden sm:max-w-5xl',
					children: [
						h.div
							.attr('data-testid', 'create-project-scroll-area')
							.class('min-h-0 flex-1 space-y-4 overflow-y-auto')
							.children(
								DialogHeader(h).children(
									DialogTitle(h, dialog).children('Create new project'),
									DialogDescription(h, dialog).children(
										'A project is a reusable recipe for repositories and their setup instructions. It creates a workspace for each task that uses it.',
									),
								),
								ProjectCreatorWired(h, {
									props: { onCreated: (project) => model.relay.push?.(project) },
									onEmit: {
										RequestedCancel: () => CreateProjectDialogMessage.RequestedCancelCreator(),
										ChangedSubmitting: ({ submitting }) =>
											CreateProjectDialogMessage.ChangedSubmitting({ submitting }),
									},
								}),
							),
					],
				}) ?? h.text(''),
		}),
})
