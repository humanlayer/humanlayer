import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { heldStream } from '@humanlayer/ui/effect-ui/store'
import { eq } from '@tanstack/db'
import { Schema, Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { pathnameStream, pathParamStream } from '@/effect-ui/router.ui'

import { formatDocumentTitle } from './documentTitle'

export const DynamicDocumentTitleMessage = UiSchema.TaggedEnum({
	ChangedPathname: { pathname: Schema.String },
	ChangedTaskId: { taskId: Schema.NullOr(Schema.String) },
	ChangedArtifactId: { artifactId: Schema.NullOr(Schema.String) },
	ChangedTask: { taskId: Schema.String, name: Schema.NullOr(Schema.String) },
	ChangedArtifact: { artifactId: Schema.String, fileName: Schema.NullOr(Schema.String) },
})

const DynamicDocumentTitleModel = Schema.Struct({
	pathname: Schema.String,
	taskId: Schema.NullOr(Schema.String),
	artifactId: Schema.NullOr(Schema.String),
	task: Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.NullOr(Schema.String) })),
	artifact: Schema.NullOr(Schema.Struct({ id: Schema.String, fileName: Schema.NullOr(Schema.String) })),
})
type Model = typeof DynamicDocumentTitleModel.Type

const taskDetailIdOf = (model: Model) => (model.pathname.startsWith('/tasks/') && model.taskId ? model.taskId : null)

const artifactDetailIdOf = (model: Model) =>
	model.pathname.startsWith('/artifacts/') && model.artifactId ? model.artifactId : null

// What the `<title>` of the React component held. A row read for another id is not this page's.
export const documentTitleOf = (model: Model): string => {
	const artifactId = artifactDetailIdOf(model)
	const taskId = taskDetailIdOf(model)
	let resourceName: string | null | undefined = null
	if (artifactId !== null) {
		resourceName = model.artifact?.id === artifactId ? model.artifact.fileName : undefined
	} else if (taskId !== null) {
		resourceName = model.task?.id === taskId ? model.task.name : undefined
	}
	return formatDocumentTitle(resourceName, import.meta.env.VITE_PUBLIC_DEVSTACK_ID || 'HumanLayer Cloud')
}

// A `<title>` that React hoisted into the head shadowed the page's own title while it lived: the title is set while the Subscription runs, and the page's own comes back when it stops.
const documentTitleStream = (title: string) =>
	heldStream({
		hold: () => {
			const previous = document.title
			document.title = title
			return () => {
				document.title = previous
			}
		},
	})

// Keeps the browser tab's title in step with the open task or artifact. Draws nothing.
// Draw it as `DynamicDocumentTitle(h, { key? })`.
export const DynamicDocumentTitle = Html.component({
	name: 'DynamicDocumentTitle',
	model: DynamicDocumentTitleModel,
	message: DynamicDocumentTitleMessage,
}).make({
	init: () => ({ pathname: '', taskId: null, artifactId: null, task: null, artifact: null }),
	update: {
		ChangedPathname: ($, { pathname }) => $.evolve({ pathname }),
		ChangedTaskId: ($, { taskId }) => $.evolve({ taskId }),
		ChangedArtifactId: ($, { artifactId }) => $.evolve({ artifactId }),
		ChangedTask: ($, { taskId, name }) => $.evolve({ task: { id: taskId, name } }),
		ChangedArtifact: ($, { artifactId, fileName }) => $.evolve({ artifact: { id: artifactId, fileName } }),
	},
	subscriptions: ({ model }) => {
		const taskId = taskDetailIdOf(model)
		const artifactId = artifactDetailIdOf(model)
		return [
			Subscription.make(
				'pathname',
				pathnameStream().pipe(
					Stream.map((pathname) => DynamicDocumentTitleMessage.ChangedPathname({ pathname })),
				),
			),
			Subscription.make(
				'task-id',
				pathParamStream('taskId').pipe(
					Stream.map((id) => DynamicDocumentTitleMessage.ChangedTaskId({ taskId: id ?? null })),
				),
			),
			Subscription.make(
				'artifact-id',
				pathParamStream('artifactId').pipe(
					Stream.map((id) => DynamicDocumentTitleMessage.ChangedArtifactId({ artifactId: id ?? null })),
				),
			),
			taskId !== null &&
				Subscription.make('task', [taskId], ([id]) =>
					syncLiveQueryStream((q, { tasksCollection }) =>
						q
							.from({ tasks: tasksCollection })
							.where(({ tasks }) => eq(tasks.id, id))
							.select(({ tasks }) => ({ name: tasks.name })),
					).pipe(
						Stream.map((read) =>
							DynamicDocumentTitleMessage.ChangedTask({ taskId: id, name: read.data?.[0]?.name ?? null }),
						),
					),
				),
			artifactId !== null &&
				Subscription.make('artifact', [artifactId], ([id]) =>
					syncLiveQueryStream((q, { artifactsCollection }) =>
						q
							.from({ artifacts: artifactsCollection })
							.where(({ artifacts }) => eq(artifacts.id, id))
							.select(({ artifacts }) => ({ fileName: artifacts.file_name })),
					).pipe(
						Stream.map((read) =>
							DynamicDocumentTitleMessage.ChangedArtifact({
								artifactId: id,
								fileName: read.data?.[0]?.fileName ?? null,
							}),
						),
					),
				),
			Subscription.make('document-title', [documentTitleOf(model)], ([title]) => documentTitleStream(title)),
		]
	},
	view: (h) => h.text(''),
})
