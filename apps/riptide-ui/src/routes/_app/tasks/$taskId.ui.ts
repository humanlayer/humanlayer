import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { isMobileStream, readIsMobileNow } from '@humanlayer/ui/hooks/use-mobile.ui'
import { Effect, Schema, Stream } from 'effect'
import z from 'zod/v4'

import { DesktopTaskDetailPage } from '@/components/task-detail/DesktopTaskDetailPage.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { pathParamStream, readRouter, routerStateStream } from '@/effect-ui/router.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { minimalistLayoutOf, minimalistLayoutStream } from '@/hooks/use-minimalist-layout.ui'
import { openInNativeApp, planDeepLinkHandoff } from '@/hooks/useDeepLinkHandoff.ui'
import { optionalBooleanSearchParam } from '@/lib/search-params'
import { MinimalistTaskPage } from '@/minimalist/components/TaskPage.ui'
import { WiredMobileTaskDetailPage } from '@/mobile/pages/wired/WiredMobileTaskDetailPage.ui'

export const taskDetailSearchSchema = z.object({
	session: z.string().optional(),
	view: z.literal('changes').optional(),
	pr: optionalBooleanSearchParam,
	from: z.enum(['archive-tasks']).optional(),
	artifactId: z.string().optional(),
	commentId: z.string().optional(),
	/** V2 comment deep link: one-shot reveal of a root/reply ID (with artifactId). */
	comment: z.string().optional(),
	headingId: z.string().optional(),
	focus: z.literal('workspace').optional(),
	/** With artifactId: open the artifact viewer fullscreen on load. */
	fullscreen: optionalBooleanSearchParam,
	diffFileId: z.string().optional(),
	diffCommentId: z.string().optional(),
	diffPresentation: z.enum(['sidebar', 'primary', 'fullscreen']).optional(),
	deep: z.boolean().optional(),
})

type TaskDetailSearch = z.infer<typeof taskDetailSearchSchema>

// The route's `validateSearch` result: a search the schema rejects reads as empty.
const searchOf = (raw: Readonly<Record<string, unknown>>): TaskDetailSearch => {
	const parsed = taskDetailSearchSchema.safeParse(raw)
	return parsed.success ? parsed.data : {}
}

// SAFETY: the router parses search params into an object, as `Route.useSearch()` assumed.
const rawSearchOf = (search: unknown) => search as Readonly<Record<string, unknown>>

const searchNow = (): TaskDetailSearch => searchOf(rawSearchOf(readRouter().state.location.search))

const taskIdNow = (): string | null => {
	// SAFETY: route params are strings.
	const params = readRouter().state.matches.at(-1)?.params as Readonly<Record<string, string>> | undefined
	return params?.taskId ?? null
}

const userIdNow = (): string | null => (hasBridge(AuthBridge) ? (readBridge(AuthBridge).user?.id ?? null) : null)

const OpenInNativeApp = Command.make(
	'app/task-detail/OpenInNativeApp',
	{ args: { target: Schema.String } },
	({ target }) => openInNativeApp(target).pipe(Effect.as(Component.noop)),
)

const StandardTaskDetailPageMessage = UiSchema.TaggedEnum({
	ChangedIsMobile: { isMobile: Schema.Boolean },
	ReachedDeepLinkInputs: {
		path: Schema.String,
		deep: Schema.UndefinedOr(Schema.Boolean),
		rawSearch: Schema.String,
		userId: Schema.NullOr(Schema.String),
	},
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
})

const StandardTaskDetailPage = Html.component({
	name: 'StandardTaskDetailPage',
	props: Schema.Struct({ taskId: Schema.String, search: opaque<TaskDetailSearch>() }),
	model: Schema.Struct({
		isMobile: Schema.Boolean,
		userId: Schema.NullOr(Schema.String),
		// The hook's `attemptedTargetRef`.
		attemptedTarget: Schema.NullOr(Schema.String),
	}),
	message: StandardTaskDetailPageMessage,
	restore: false,
}).make({
	init: () => ({ isMobile: readIsMobileNow(), userId: userIdNow(), attemptedTarget: null }),
	update: {
		ChangedIsMobile: ($, { isMobile }) => $.evolve({ isMobile }),
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		// `useDeepLinkHandoff(path, deep)`: once per target, while a user is signed in.
		ReachedDeepLinkInputs: ($, { path, deep, rawSearch, userId }) => {
			const target = planDeepLinkHandoff({
				path,
				deep,
				rawSearch,
				userId,
				attemptedTarget: $.model.attemptedTarget,
			})
			return target === null
				? $.model
				: $.evolve({ attemptedTarget: target }).run(OpenInNativeApp.make({ target }))
		},
	},
	subscriptions: ({ props, model }) => [
		Subscription.make(
			'is-mobile',
			isMobileStream().pipe(
				Stream.map((isMobile) => StandardTaskDetailPageMessage.ChangedIsMobile({ isMobile })),
			),
		),
		Subscription.make(
			'user-id',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ user }) => user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => StandardTaskDetailPageMessage.ChangedUserId({ userId })),
			),
		),
		// The hook's effect: it ran again when the path, `deep`, the raw query string or the user changed.
		Subscription.make(
			'deep-link-handoff',
			[`nav/tasks/${props.taskId}`, props.search.deep ?? null, window.location.search, model.userId],
			([path, deep, rawSearch, userId]) =>
				Stream.succeed(
					StandardTaskDetailPageMessage.ReachedDeepLinkInputs({
						path,
						deep: deep ?? undefined,
						rawSearch,
						userId,
					}),
				),
		),
	],
	view: (h, model) => {
		const { taskId, search } = h.props
		const { from, artifactId, commentId, fullscreen, focus, diffFileId, diffCommentId, diffPresentation } = search
		if (model.isMobile) {
			return WiredMobileTaskDetailPage(h, { props: { taskId } })
		}
		return DesktopTaskDetailPage(h, {
			key: taskId,
			props: {
				taskId,
				from,
				searchArtifactId: artifactId ?? null,
				searchCommentId: commentId ?? null,
				searchFullscreen: fullscreen ?? null,
				searchDiff: {
					diffFileId: diffFileId ?? null,
					diffCommentId: diffCommentId ?? null,
					diffPresentation: diffPresentation ?? null,
				},
				searchFocus: focus,
			},
		})
	},
})

const TaskDetailPageMessage = UiSchema.TaggedEnum({
	ChangedMinimalistLayout: { minimalist: Schema.Boolean },
	ChangedTaskId: { taskId: Schema.NullOr(Schema.String) },
	ChangedSearch: { search: opaque<TaskDetailSearch>() },
})

// The page of `/_app/tasks/$taskId`: the minimalist task page, or the task detail of the standard layout (the mobile
// page on a narrow screen). Draw it as `TaskDetailPage(h, { props: {} })` where the router bridge is published, under
// a `UiProvider` in the minimalist layout.
export const TaskDetailPage = Html.component({
	name: 'TaskDetailPage',
	props: Schema.Struct({}),
	model: Schema.Struct({
		minimalist: Schema.Boolean,
		taskId: Schema.NullOr(Schema.String),
		search: opaque<TaskDetailSearch>(),
	}),
	message: TaskDetailPageMessage,
	restore: false,
}).make({
	init: () => ({
		minimalist: minimalistLayoutOf(useSettingsStore.getState().minimalistUiEnabled, readRouter().state.location),
		taskId: taskIdNow(),
		search: searchNow(),
	}),
	update: {
		ChangedMinimalistLayout: ($, { minimalist }) => $.evolve({ minimalist }),
		ChangedTaskId: ($, { taskId }) => $.evolve({ taskId }),
		ChangedSearch: ($, { search }) => $.evolve({ search }),
	},
	subscriptions: () => [
		Subscription.make(
			'minimalist',
			minimalistLayoutStream().pipe(
				Stream.map((minimalist) => TaskDetailPageMessage.ChangedMinimalistLayout({ minimalist })),
			),
		),
		Subscription.make(
			'task-id',
			pathParamStream('taskId').pipe(
				Stream.map((taskId) => TaskDetailPageMessage.ChangedTaskId({ taskId: taskId ?? null })),
			),
		),
		Subscription.make(
			'search',
			routerStateStream((state) => rawSearchOf(state.location.search)).pipe(
				Stream.map((raw) => TaskDetailPageMessage.ChangedSearch({ search: searchOf(raw) })),
			),
		),
	],
	view: (h, { minimalist, taskId, search }) => {
		if (taskId === null) {
			return h.text('')
		}
		if (minimalist) {
			return MinimalistTaskPage(h, { key: taskId, props: { taskId, sessionId: search.session } })
		}
		return StandardTaskDetailPage(h, { props: { taskId, search } })
	},
})
