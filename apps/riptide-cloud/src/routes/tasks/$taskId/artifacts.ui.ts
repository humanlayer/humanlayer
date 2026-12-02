import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card } from '@humanlayer/ui/components/card.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { eq } from '@tanstack/db'
import { Effect, Schema, Stream } from 'effect'
import { FileQuestion } from 'lucide'

import type { TableArtifact } from '@/components/artifact-table/ArtifactTable'
import { ArtifactTable } from '@/components/artifact-table/ArtifactTable.ui'
import { HotkeyScopeBoundary } from '@/components/HotkeyScopeBoundary.ui'
import { OrganizationSwitcher } from '@/components/OrganizationSwitcher.ui'
import { hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { hrefOf, navigate, pathParamStream, readRouter } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { ArtifactTableHotkeyAction, artifactTableHotkeyStream } from '@/hooks/useArtifactTableHotkeys.ui'

import { type ArtifactCommentCountRow, countArtifactComments } from './comment-counts'

const FocusSource = Schema.NullOr(Schema.Literals(['mouse', 'keyboard']))

type ArtifactRow = Omit<TableArtifact, 'comment_count'>

const TaskArtifactsMessage = UiSchema.TaggedEnum({
	ChangedTaskId: { taskId: Schema.String },
	ChangedFocus: { focusedArtifactId: Schema.NullOr(Schema.String), focusSource: FocusSource },
	ChangedTask: { found: Schema.Boolean, isReady: Schema.Boolean },
	ChangedArtifacts: {
		artifacts: Schema.NullOr(opaque<ArtifactRow[]>()),
		isLoading: Schema.Boolean,
		isError: Schema.Boolean,
	},
	ChangedComments: { comments: opaque<ArtifactCommentCountRow[]>() },
	PressedFocusNext: {},
	PressedFocusPrevious: {},
	PressedActivate: { artifactId: Schema.String },
	PressedEscape: {},
	EnteredRow: { artifact: opaque<TableArtifact>() },
	ClickedRetry: {},
	ClickedBackToTasks: {},
	PreloadedBackToTasks: {},
})

// `setFocusedArtifactId(id, source)` from the focus store.
const FocusArtifact = Command.make(
	'cloud/task-artifacts/FocusArtifact',
	{ args: { artifactId: Schema.String, source: Schema.Literals(['mouse', 'keyboard']) } },
	({ artifactId, source }) =>
		Effect.sync(() => {
			useFocusStore.getState().setFocusedArtifactId(artifactId, source)
			return Component.noop
		}),
)

// `handleActivateArtifact`.
const ActivateArtifact = Command.make(
	'cloud/task-artifacts/ActivateArtifact',
	{ args: { artifactId: Schema.String } },
	({ artifactId }) =>
		navigate({ to: '/artifacts/$artifactId', params: { artifactId } }).pipe(Effect.as(Component.noop)),
)

// `navigate({ to: '/tasks' })`: Esc, and the "Back to Tasks" link's click.
const GoToTasks = Command.make('cloud/task-artifacts/GoToTasks', { args: {} }, () =>
	navigate({ to: '/tasks' }).pipe(Effect.as(Component.noop)),
)

// The router's `defaultPreload: 'intent'` on a `<Link>`: load the target route when the pointer or focus arrives.
const PreloadTasks = Command.make('cloud/task-artifacts/PreloadTasks', { args: {} }, () =>
	Effect.promise(() =>
		readRouter()
			.preloadRoute({ to: '/tasks' })
			.then(
				() => undefined,
				() => undefined,
			),
	).pipe(Effect.as(Component.noop)),
)

// The Retry button's `window.location.reload()`.
const ReloadPage = Command.make('cloud/task-artifacts/ReloadPage', {}, () =>
	Effect.sync(() => {
		window.location.reload()
		return Component.noop
	}),
)

// `artifactList`: the artifacts with their comment counts (none until the artifacts query has data).
const artifactListOf = (artifacts: ArtifactRow[] | null, comments: ArtifactCommentCountRow[]): TableArtifact[] => {
	if (!artifacts) {
		return []
	}
	const commentCounts = countArtifactComments(comments)
	return artifacts.map((artifact) => ({ ...artifact, comment_count: commentCounts.get(artifact.id) ?? 0 }))
}

// The artifact id after j (`step` 1) or k (`step` -1): the first or last when none is focused, else the neighbour, wrapping.
const steppedArtifactId = (
	artifacts: readonly TableArtifact[],
	focusedArtifactId: string | null,
	step: 1 | -1,
): string | null => {
	if (artifacts.length === 0) {
		return null
	}
	if (!focusedArtifactId) {
		return (step === 1 ? artifacts[0] : artifacts[artifacts.length - 1])?.id ?? null
	}
	const currentIndex = artifacts.findIndex((artifact) => artifact.id === focusedArtifactId)
	let nextIndex = currentIndex + 1
	if (step === 1) {
		nextIndex = currentIndex >= artifacts.length - 1 ? 0 : currentIndex + 1
	} else {
		nextIndex = currentIndex <= 0 ? artifacts.length - 1 : currentIndex - 1
	}
	return artifacts[nextIndex]?.id ?? null
}

const taskIdOf = (value: unknown) => (typeof value === 'string' ? value : '')

// The artifacts of one task: a table with keyboard navigation, or the loading, error and not found states.
// Draw it as `TasksTaskIdArtifactsRoute(h, { props: {} })`.
export const TasksTaskIdArtifactsRoute = Html.component({
	name: 'TasksTaskIdArtifactsRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({
		taskId: Schema.String,
		focusedArtifactId: Schema.NullOr(Schema.String),
		focusSource: FocusSource,
		// `taskData?.[0]` and `isReady` of the task query.
		taskFound: Schema.Boolean,
		taskReady: Schema.Boolean,
		// `artifacts` of the artifacts query: null while it has no data.
		artifacts: Schema.NullOr(opaque<ArtifactRow[]>()),
		artifactsLoading: Schema.Boolean,
		artifactsError: Schema.Boolean,
		comments: opaque<ArtifactCommentCountRow[]>(),
	}),
	message: TaskArtifactsMessage,
	restore: false,
}).make({
	init: () => {
		const { focusedArtifactId, focusSource } = useFocusStore.getState()
		return {
			taskId: taskIdOf(
				(readRouter().state.matches.at(-1)?.params as Record<string, unknown> | undefined)?.taskId,
			),
			focusedArtifactId,
			focusSource,
			taskFound: false,
			taskReady: false,
			artifacts: null,
			artifactsLoading: true,
			artifactsError: false,
			comments: [],
		}
	},
	update: {
		ChangedTaskId: ($, { taskId }) => $.evolve({ taskId }),
		ChangedFocus: ($, { focusedArtifactId, focusSource }) => $.evolve({ focusedArtifactId, focusSource }),
		ChangedTask: ($, { found, isReady }) => $.evolve({ taskFound: found, taskReady: isReady }),
		ChangedArtifacts: ($, { artifacts, isLoading, isError }) =>
			$.evolve({ artifacts, artifactsLoading: isLoading, artifactsError: isError }),
		ChangedComments: ($, { comments }) => $.evolve({ comments }),
		PressedFocusNext: ($) => {
			const artifactList = artifactListOf($.model.artifacts, $.model.comments)
			const artifactId = steppedArtifactId(artifactList, $.model.focusedArtifactId, 1)
			return artifactId === null ? $.model : $.run(FocusArtifact.make({ artifactId, source: 'keyboard' }))
		},
		PressedFocusPrevious: ($) => {
			const artifactList = artifactListOf($.model.artifacts, $.model.comments)
			const artifactId = steppedArtifactId(artifactList, $.model.focusedArtifactId, -1)
			return artifactId === null ? $.model : $.run(FocusArtifact.make({ artifactId, source: 'keyboard' }))
		},
		// The hook looked the focused artifact up in the table's artifacts and did nothing when it was not there.
		PressedActivate: ($, { artifactId }) =>
			artifactListOf($.model.artifacts, $.model.comments).some((artifact) => artifact.id === artifactId)
				? $.run(ActivateArtifact.make({ artifactId }))
				: $.model,
		PressedEscape: ($) => $.run(GoToTasks.make({})),
		// `shouldIgnoreMouseEvent()`: a row only takes focus from the pointer while the last focus came from it.
		EnteredRow: ($, { artifact }) =>
			$.model.focusSource !== 'mouse'
				? $.model
				: $.run(FocusArtifact.make({ artifactId: artifact.id, source: 'mouse' })),
		ClickedRetry: ($) => $.run(ReloadPage.make({})),
		ClickedBackToTasks: ($) => $.run(GoToTasks.make({})),
		PreloadedBackToTasks: ($) => $.run(PreloadTasks.make({})),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'task-artifacts-task-id',
			pathParamStream('taskId').pipe(
				Stream.filter((taskId): taskId is string => typeof taskId === 'string'),
				Stream.map((taskId) => TaskArtifactsMessage.ChangedTaskId({ taskId })),
			),
		),
		Subscription.make(
			'task-artifacts-focus',
			Stream.merge(
				zustandStream(useFocusStore, (state) => state.focusedArtifactId),
				zustandStream(useFocusStore, (state) => state.focusSource),
			).pipe(
				Stream.map(() => {
					const { focusedArtifactId, focusSource } = useFocusStore.getState()
					return TaskArtifactsMessage.ChangedFocus({ focusedArtifactId, focusSource })
				}),
			),
		),
		// Preload full artifact content for this task so navigation to detail view is instant.
		Subscription.make('task-artifacts-preload', [model.taskId], ([taskId]) =>
			syncLiveQueryStream((q, sync) =>
				q.from({ artifacts: sync.artifactsCollection }).where(({ artifacts }) => eq(artifacts.task_id, taskId)),
			).pipe(Stream.drain),
		),
		Subscription.make('task-artifacts-task', [model.taskId], ([taskId]) =>
			syncLiveQueryStream((q, sync) =>
				q
					.from({ tasks: sync.tasksCollection })
					.where(({ tasks }) => eq(tasks.id, taskId))
					.select(({ tasks }) => ({ name: tasks.name })),
			).pipe(
				Stream.map((read) =>
					TaskArtifactsMessage.ChangedTask({ found: read.data?.[0] !== undefined, isReady: read.isReady }),
				),
			),
		),
		Subscription.make('task-artifacts-artifacts', [model.taskId], ([taskId]) =>
			syncLiveQueryStream((q, sync) =>
				q
					.from({ artifacts: sync.artifactsMetadataCollection })
					.leftJoin({ tasks: sync.tasksCollection }, ({ artifacts, tasks }) =>
						eq(artifacts.task_id, tasks.id),
					)
					.where(({ artifacts }) => eq(artifacts.task_id, taskId))
					.select(({ artifacts, tasks }) => ({
						id: artifacts.id,
						file_name: artifacts.file_name,
						task_id: artifacts.task_id,
						task_slug: artifacts.task_slug,
						task_name: tasks?.name,
						last_updated_at: artifacts.last_updated_at,
						frontmatter: artifacts.frontmatter,
						is_deleted: artifacts.is_deleted,
					}))
					.orderBy(({ artifacts }) => artifacts.last_updated_at, 'desc'),
			).pipe(
				Stream.map((read) =>
					TaskArtifactsMessage.ChangedArtifacts({
						// SAFETY: the select above yields exactly the fields of ArtifactRow.
						artifacts: read.data ? (read.data as ArtifactRow[]) : null,
						isLoading: read.isLoading,
						isError: read.isError,
					}),
				),
			),
		),
		// Comments for this task, to count per artifact.
		Subscription.make('task-artifacts-comments', [model.taskId], ([taskId]) =>
			syncLiveQueryStream((q, sync) =>
				q
					.from({ comments: sync.artifactCommentsCollection })
					.where(({ comments }) => eq(comments.task_id, taskId))
					.select(({ comments }) => ({ artifact_id: comments.artifact_id, is_deleted: comments.is_deleted })),
			).pipe(
				Stream.map((read) =>
					TaskArtifactsMessage.ChangedComments({
						// SAFETY: the select above yields exactly the fields of ArtifactCommentCountRow.
						comments: (read.data ?? []) as ArtifactCommentCountRow[],
					}),
				),
			),
		),
		// `useArtifactTableHotkeys`.
		Subscription.make(
			'task-artifacts-table-hotkeys',
			[HOTKEY_SCOPES.TASK_ARTIFACTS_LIST, model.focusedArtifactId],
			([scope, focusedArtifactId]) =>
				artifactTableHotkeyStream({ scope, focusedArtifactId }).pipe(
					Stream.map((action) =>
						ArtifactTableHotkeyAction.$match(action, {
							FocusNext: () => TaskArtifactsMessage.PressedFocusNext(),
							FocusPrevious: () => TaskArtifactsMessage.PressedFocusPrevious(),
							Activate: ({ artifactId }) => TaskArtifactsMessage.PressedActivate({ artifactId }),
						}),
					),
				),
		),
		// Esc: go back to the tasks list.
		Subscription.make(
			'task-artifacts-escape',
			hotkeyStream('Escape', { scopes: [HOTKEY_SCOPES.TASK_ARTIFACTS_LIST] }).pipe(
				Stream.map(() => TaskArtifactsMessage.PressedEscape()),
			),
		),
	],
	view: (h, model) => {
		const artifactList = artifactListOf(model.artifacts, model.comments)

		if (artifactList.length === 0 && model.artifactsError) {
			return h.div
				.class('flex items-center justify-center h-full')
				.children(
					h.div
						.class('text-center')
						.children(
							h.p.class('text-destructive mb-4').children('Failed to load artifacts'),
							h.button
								.class('text-sm text-muted-foreground hover:underline')
								.on('click', TaskArtifactsMessage.ClickedRetry())
								.children('Retry'),
						),
				)
		}

		if (artifactList.length === 0 && model.artifactsLoading) {
			return h.div
				.class('flex flex-col items-center justify-center h-full gap-3')
				.children(
					SyncGridAnimation(h, { variant: 'snake', speed: 120, class: 'w-8 text-muted-foreground' }),
					h.p.class('text-sm text-muted-foreground').children('Loading artifacts...'),
				)
		}

		// Task not found: collection is synced but task doesn't exist.
		if (!model.taskFound && model.taskReady) {
			return h.div.class('flex items-center justify-center h-full').children(
				Card(h, { class: 'p-8 text-center max-w-md' }).children(
					Icon(h, 'FileQuestion', FileQuestion, { class: 'h-12 w-12 mx-auto text-muted-foreground mb-4' }),
					h.h2.class('font-mono uppercase tracking-wider mb-2').children('Task Not Found'),
					h.p
						.class('text-sm text-muted-foreground mb-6')
						.children('This task may be in a different organization.'),
					h.div.class('flex flex-col gap-3 items-center').children(
						OrganizationSwitcher(h, { key: 'organization-switcher' }),
						Button(h, { variant: 'ghost', size: 'sm', element: h.a.attr('href', hrefOf({ to: '/tasks' })) })
							.on(
								'click',
								({ button, ctrl, meta, shift, alt }) =>
									button === 0 && !ctrl && !meta && !shift && !alt
										? TaskArtifactsMessage.ClickedBackToTasks()
										: undefined,
								{ preventDefault: true },
							)
							.on('mouseenter', TaskArtifactsMessage.PreloadedBackToTasks())
							.on('focus', TaskArtifactsMessage.PreloadedBackToTasks())
							.children('Back to Tasks'),
					),
				),
			)
		}

		return HotkeyScopeBoundary(h, {
			props: { scope: HOTKEY_SCOPES.TASK_ARTIFACTS_LIST, componentName: 'TaskArtifactsPage' },
			slots: {
				children: h.div.class('p-6').children(
					ArtifactTable(h, {
						props: {
							artifacts: artifactList,
							isLoading: model.artifactsLoading,
							focusedArtifactId: model.focusedArtifactId,
						},
						onEmit: {
							EnteredRow: ({ artifact }) => TaskArtifactsMessage.EnteredRow({ artifact }),
							LeftRow: () => undefined,
						},
					}),
				),
			},
		})
	},
})
