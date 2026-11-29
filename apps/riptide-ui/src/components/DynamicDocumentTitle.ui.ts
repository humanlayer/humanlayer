import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { heldStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { eq } from '@tanstack/db'
import { Schema, Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { pathnameStream, pathParamStream } from '@/effect-ui/router.ui'
import { artifactContentStream } from '@/hooks/live-queries/useArtifactContent.ui'
import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'

import { formatDocumentTitle, PRODUCT_NAME } from './documentTitle'

export const DynamicDocumentTitleMessage = UiSchema.TaggedEnum({
	ChangedPathname: { pathname: Schema.String },
	ChangedSessionId: { sessionId: Schema.NullOr(Schema.String) },
	ChangedTaskId: { taskId: Schema.NullOr(Schema.String) },
	ChangedSelectedArtifactId: { artifactId: Schema.NullOr(Schema.String) },
	ChangedIsFullscreen: { isFullscreen: Schema.Boolean },
	ChangedIsFullscreenModalOpen: { isFullscreenModalOpen: Schema.Boolean },
	// `title` is the session row's title, `null` while the row is missing. Read it only for the session it names.
	ChangedSession: { sessionId: Schema.String, title: Schema.NullOr(Schema.String) },
	ChangedTask: { taskId: Schema.String, name: Schema.NullOr(Schema.String) },
	ChangedArtifactFileName: { artifactId: Schema.String, fileName: Schema.NullOr(Schema.String) },
})

const DynamicDocumentTitleModel = Schema.Struct({
	pathname: Schema.String,
	sessionId: Schema.NullOr(Schema.String),
	taskId: Schema.NullOr(Schema.String),
	selectedArtifactId: Schema.NullOr(Schema.String),
	isFullscreen: Schema.Boolean,
	isFullscreenModalOpen: Schema.Boolean,
	session: Schema.NullOr(Schema.Struct({ id: Schema.String, title: Schema.NullOr(Schema.String) })),
	task: Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.NullOr(Schema.String) })),
	artifact: Schema.NullOr(Schema.Struct({ id: Schema.String, fileName: Schema.NullOr(Schema.String) })),
})
type Model = typeof DynamicDocumentTitleModel.Type

const sessionDetailIdOf = (model: Model) =>
	model.pathname.startsWith('/sessions/') && model.sessionId ? model.sessionId : null

const taskDetailIdOf = (model: Model) => (model.pathname.startsWith('/tasks/') && model.taskId ? model.taskId : null)

const resourceNameOf = (model: Model, sessionId: string | null, taskId: string | null) => {
	if (taskId !== null) {
		return model.task?.id === taskId ? model.task.name : undefined
	}
	if (sessionId !== null) {
		const title = model.session?.id === sessionId ? model.session.title : null
		return title || `Session ${sessionId.slice(0, 8)}`
	}
	return null
}

// What the `<title>` of the React component held.
export const documentTitleOf = (model: Model): string => {
	const sessionId = sessionDetailIdOf(model)
	const taskId = taskDetailIdOf(model)
	const selectedArtifactId = model.selectedArtifactId
	const artifactFileName =
		selectedArtifactId !== null && model.artifact?.id === selectedArtifactId ? model.artifact.fileName : null
	const isArtifactFullscreen =
		(taskId !== null || sessionId !== null) &&
		!!selectedArtifactId &&
		(model.isFullscreen || model.isFullscreenModalOpen)
	return formatDocumentTitle({
		resourceName: resourceNameOf(model, sessionId, taskId),
		artifactFilename: artifactFileName,
		isArtifactFullscreen,
		defaultTitle: import.meta.env.VITE_PUBLIC_DEVSTACK_ID || PRODUCT_NAME,
	})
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

// Keeps the browser tab's title in step with the open session or task, and the artifact in fullscreen. Draws nothing.
// Draw it as `DynamicDocumentTitle(h, { props: {} })`.
export const DynamicDocumentTitle = Html.component({
	name: 'DynamicDocumentTitle',
	model: DynamicDocumentTitleModel,
	message: DynamicDocumentTitleMessage,
}).make({
	init: () => ({
		pathname: '',
		sessionId: null,
		taskId: null,
		selectedArtifactId: null,
		isFullscreen: false,
		isFullscreenModalOpen: false,
		session: null,
		task: null,
		artifact: null,
	}),
	update: {
		ChangedPathname: ($, { pathname }) => $.evolve({ pathname }),
		ChangedSessionId: ($, { sessionId }) => $.evolve({ sessionId }),
		ChangedTaskId: ($, { taskId }) => $.evolve({ taskId }),
		ChangedSelectedArtifactId: ($, { artifactId }) => $.evolve({ selectedArtifactId: artifactId }),
		ChangedIsFullscreen: ($, { isFullscreen }) => $.evolve({ isFullscreen }),
		ChangedIsFullscreenModalOpen: ($, { isFullscreenModalOpen }) => $.evolve({ isFullscreenModalOpen }),
		ChangedSession: ($, { sessionId, title }) => $.evolve({ session: { id: sessionId, title } }),
		ChangedTask: ($, { taskId, name }) => $.evolve({ task: { id: taskId, name } }),
		ChangedArtifactFileName: ($, { artifactId, fileName }) => $.evolve({ artifact: { id: artifactId, fileName } }),
	},
	subscriptions: ({ model }) => {
		const sessionId = sessionDetailIdOf(model)
		const taskId = taskDetailIdOf(model)
		return [
			Subscription.make(
				'pathname',
				pathnameStream().pipe(
					Stream.map((pathname) => DynamicDocumentTitleMessage.ChangedPathname({ pathname })),
				),
			),
			Subscription.make(
				'session-id',
				pathParamStream('sessionId').pipe(
					Stream.map((id) => DynamicDocumentTitleMessage.ChangedSessionId({ sessionId: id ?? null })),
				),
			),
			Subscription.make(
				'task-id',
				pathParamStream('taskId').pipe(
					Stream.map((id) => DynamicDocumentTitleMessage.ChangedTaskId({ taskId: id ?? null })),
				),
			),
			Subscription.make(
				'selected-artifact-id',
				zustandStream(useArtifactViewerStore, (state) => state.selectedArtifactId).pipe(
					Stream.map((artifactId) => DynamicDocumentTitleMessage.ChangedSelectedArtifactId({ artifactId })),
				),
			),
			Subscription.make(
				'is-fullscreen',
				zustandStream(useArtifactViewerStore, (state) => state.isFullscreen).pipe(
					Stream.map((isFullscreen) => DynamicDocumentTitleMessage.ChangedIsFullscreen({ isFullscreen })),
				),
			),
			Subscription.make(
				'is-fullscreen-modal-open',
				zustandStream(useArtifactViewerStore, (state) => state.isFullscreenModalOpen).pipe(
					Stream.map((isFullscreenModalOpen) =>
						DynamicDocumentTitleMessage.ChangedIsFullscreenModalOpen({ isFullscreenModalOpen }),
					),
				),
			),
			sessionId !== null &&
				Subscription.make('session', [sessionId], ([id]) =>
					syncLiveQueryStream((q, { sessionsCollection }) =>
						q.from({ sessions: sessionsCollection }).where(({ sessions }) => eq(sessions.id, id)),
					).pipe(
						Stream.map((read) =>
							DynamicDocumentTitleMessage.ChangedSession({
								sessionId: id,
								title: read.data?.[0]?.title ?? null,
							}),
						),
					),
				),
			taskId !== null &&
				Subscription.make('task', [taskId], ([id]) =>
					syncLiveQueryStream((q, { tasksCollection }) =>
						q.from({ tasks: tasksCollection }).where(({ tasks }) => eq(tasks.id, id)),
					).pipe(
						Stream.map((read) =>
							DynamicDocumentTitleMessage.ChangedTask({ taskId: id, name: read.data?.[0]?.name ?? null }),
						),
					),
				),
			model.selectedArtifactId !== null &&
				Subscription.make('artifact', [model.selectedArtifactId], ([id]) =>
					artifactContentStream(id).pipe(
						Stream.map(({ artifact }) =>
							DynamicDocumentTitleMessage.ChangedArtifactFileName({
								artifactId: id,
								fileName: artifact?.file_name ?? null,
							}),
						),
					),
				),
			Subscription.make('document-title', [documentTitleOf(model)], ([title]) => documentTitleStream(title)),
		]
	},
	view: (h) => h.text(''),
})
