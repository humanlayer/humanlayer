import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	Breadcrumb,
	BreadcrumbItem,
	BreadcrumbLink,
	BreadcrumbList,
	BreadcrumbPage,
	BreadcrumbSeparator,
} from '@humanlayer/ui/components/breadcrumb.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import { eq } from '@tanstack/db'
import type { NavigateOptions, RegisteredRouter } from '@tanstack/react-router'
import { Effect, Schema, Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { hrefOf, navigate, pathnameStream, pathParamStream, readRouter } from '@/effect-ui/router.ui'

// The `<Link>`s of the breadcrumb: where each goes.
const LinkTarget = Schema.Struct({
	kind: Schema.Literals(['tasks', 'taskArtifacts']),
	taskId: Schema.NullOr(Schema.String),
})
type LinkTarget = typeof LinkTarget.Type

const TASKS_LINK: LinkTarget = { kind: 'tasks', taskId: null }
const taskArtifactsLink = (taskId: string): LinkTarget => ({ kind: 'taskArtifacts', taskId })

const optionsOf = (link: LinkTarget): NavigateOptions<RegisteredRouter> =>
	link.kind === 'tasks' ? { to: '/tasks' } : { to: '/tasks/$taskId/artifacts', params: { taskId: link.taskId ?? '' } }

const pathOfLink = (link: LinkTarget): string =>
	link.kind === 'tasks' ? '/tasks' : `/tasks/${link.taskId ?? ''}/artifacts`

const withoutTrailingSlash = (pathname: string) =>
	pathname.endsWith('/') && pathname !== '/' ? pathname.slice(0, -1) : pathname

// What a `<Link>` marks as active by default: its path is a segment prefix of the location's.
const isActiveLink = (pathname: string, link: LinkTarget): boolean => {
	const current = withoutTrailingSlash(pathname).split('/')
	return withoutTrailingSlash(pathOfLink(link))
		.split('/')
		.every((segment, i) => segment === current[i])
}

const TaskName = Schema.Struct({ id: Schema.String, name: Schema.NullOr(Schema.String) })

// The columns of the artifact row the breadcrumb reads, with its task joined on.
interface BreadcrumbArtifact {
	readonly id: string
	readonly file_name: string
	readonly task_slug: string | null
	readonly task_id: string | null | undefined
	readonly task_name: string | null | undefined
}

const AppBreadcrumbMessage = UiSchema.TaggedEnum({
	ChangedPathname: { pathname: Schema.String },
	ChangedTaskId: { taskId: Schema.NullOr(Schema.String) },
	ChangedArtifactId: { artifactId: Schema.NullOr(Schema.String) },
	ChangedTask: { task: Schema.NullOr(TaskName) },
	ChangedArtifact: { artifact: Schema.NullOr(opaque<BreadcrumbArtifact>()) },
	ClickedLink: { link: LinkTarget },
	PreloadedLink: { link: LinkTarget },
})

const GoToLink = Command.make('cloud/breadcrumb/GoToLink', { args: { link: LinkTarget } }, ({ link }) =>
	navigate(optionsOf(link)).pipe(Effect.as(Component.noop)),
)

// The router's `defaultPreload: 'intent'` on a `<Link>`: load the target route when the pointer or focus arrives.
const PreloadLink = Command.make('cloud/breadcrumb/PreloadLink', { args: { link: LinkTarget } }, ({ link }) =>
	Effect.promise(() =>
		readRouter()
			.preloadRoute(optionsOf(link))
			.then(
				() => undefined,
				() => undefined,
			),
	).pipe(Effect.as(Component.noop)),
)

// The breadcrumb of the header: `AppBreadcrumb(h, { key? })`. It draws nothing on routes without one.
export const AppBreadcrumb = Html.component({
	name: 'AppBreadcrumb',
	model: Schema.Struct({
		pathname: Schema.String,
		taskId: Schema.NullOr(Schema.String),
		artifactId: Schema.NullOr(Schema.String),
		task: Schema.NullOr(TaskName),
		artifact: Schema.NullOr(opaque<BreadcrumbArtifact>()),
	}),
	message: AppBreadcrumbMessage,
}).make({
	init: () => ({ pathname: '', taskId: null, artifactId: null, task: null, artifact: null }),
	update: {
		ChangedPathname: ($, { pathname }) => $.evolve({ pathname }),
		ChangedTaskId: ($, { taskId }) => $.evolve({ taskId }),
		ChangedArtifactId: ($, { artifactId }) => $.evolve({ artifactId }),
		ChangedTask: ($, { task }) => $.evolve({ task }),
		ChangedArtifact: ($, { artifact }) => $.evolve({ artifact }),
		ClickedLink: ($, { link }) => $.run(GoToLink.make({ link })),
		PreloadedLink: ($, { link }) => $.run(PreloadLink.make({ link })),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'pathname',
			pathnameStream().pipe(Stream.map((pathname) => AppBreadcrumbMessage.ChangedPathname({ pathname }))),
		),
		Subscription.make(
			'task-id',
			pathParamStream('taskId').pipe(
				Stream.map((id) => AppBreadcrumbMessage.ChangedTaskId({ taskId: id ?? null })),
			),
		),
		Subscription.make(
			'artifact-id',
			pathParamStream('artifactId').pipe(
				Stream.map((id) => AppBreadcrumbMessage.ChangedArtifactId({ artifactId: id ?? null })),
			),
		),
		// Artifact detail breadcrumb data: only query when there is an artifactId.
		model.artifactId !== null &&
			Subscription.make('artifact', [model.artifactId], ([id]) =>
				syncLiveQueryStream((q, { artifactsMetadataCollection, tasksCollection }) =>
					q
						.from({ artifacts: artifactsMetadataCollection })
						.leftJoin({ tasks: tasksCollection }, ({ artifacts, tasks }) => eq(artifacts.task_id, tasks.id))
						.where(({ artifacts }) => eq(artifacts.id, id))
						.select(({ artifacts, tasks }) => ({
							id: artifacts.id,
							file_name: artifacts.file_name,
							task_slug: artifacts.task_slug,
							task_id: artifacts.task_id,
							task_name: tasks?.name,
						})),
				).pipe(
					Stream.map((read) => AppBreadcrumbMessage.ChangedArtifact({ artifact: read.data?.[0] ?? null })),
				),
			),
		// Task name data: only query when there is a taskId.
		model.taskId !== null &&
			Subscription.make('task', [model.taskId], ([id]) =>
				syncLiveQueryStream((q, { tasksCollection }) =>
					q
						.from({ tasks: tasksCollection })
						.where(({ tasks }) => eq(tasks.id, id))
						.select(({ tasks }) => ({ id: tasks.id, name: tasks.name })),
				).pipe(Stream.map((read) => AppBreadcrumbMessage.ChangedTask({ task: read.data?.[0] ?? null }))),
			),
	],
	view: (h, model) => {
		const Msg = AppBreadcrumbMessage
		const { pathname, taskId, artifactId } = model
		const segments = pathname.split('/').filter(Boolean)

		const crumb = (...items: ReadonlyArray<ReturnType<typeof BreadcrumbItem<typeof Msg.Type>>>) =>
			Breadcrumb(h).class('font-mono text-sm').children(BreadcrumbList(h).children(items))

		const pageOnly = (label: string) => crumb(BreadcrumbItem(h).children(BreadcrumbPage(h).children(label)))

		// A `<Link>` as the child of `BreadcrumbLink asChild`.
		const link = (target: LinkTarget) => {
			const active = isActiveLink(pathname, target)
			return h.a
				.attr('href', hrefOf(optionsOf(target)))
				.class(cn(active && 'active'))
				.attr('aria-current', active ? 'page' : undefined)
				.attr('data-status', active ? 'active' : undefined)
				.on(
					'click',
					({ button, ctrl, meta, shift, alt }) =>
						button === 0 && !ctrl && !meta && !shift && !alt
							? Msg.ClickedLink({ link: target })
							: undefined,
					{ preventDefault: true },
				)
				.on('mouseenter', Msg.PreloadedLink({ link: target }))
				.on('focus', Msg.PreloadedLink({ link: target }))
		}

		const tasksLink = () =>
			BreadcrumbItem(h).children(
				BreadcrumbLink(h, { class: 'cursor-pointer', element: link(TASKS_LINK) }).children('Tasks'),
			)

		const pageTooltip = (key: string, name: string, pageClass: string) =>
			Tooltip(h, {
				key,
				props: {},
				view: (tooltip) =>
					TooltipSpanTrigger(tooltip, BreadcrumbPage(h, { class: pageClass })).children(
						name,
						TooltipContent(h, tooltip, { class: 'max-w-[600px]', children: [name] }),
					),
			})

		// Tasks list
		if (segments[0] === 'tasks' && !taskId) {
			return pageOnly('Tasks')
		}

		// Task artifacts: /tasks/:taskId/artifacts
		if (segments[0] === 'tasks' && taskId) {
			const task = model.task?.id === taskId ? model.task : null
			return crumb(
				tasksLink(),
				BreadcrumbSeparator(h),
				BreadcrumbItem(h).children(
					pageTooltip('task-name', task?.name || 'Untitled Task', 'max-w-[40vw] truncate'),
				),
			)
		}

		if (segments[0] === 'artifacts') {
			if (!artifactId) {
				// /artifacts renders tasks list now
				return pageOnly('Tasks')
			}

			const artifact = model.artifact?.id === artifactId ? model.artifact : undefined
			const artifactTaskId = artifact?.task_id
			const taskLabel = (artifact && (artifact.task_name || artifact.task_slug)) || ''
			if (!artifact) {
				return crumb(tasksLink())
			}
			const taskCrumb = artifactTaskId
				? Tooltip(h, {
						key: 'task-link',
						props: {},
						view: (tooltip) =>
							TooltipTrigger(
								tooltip,
								BreadcrumbLink(h, {
									class: 'cursor-pointer max-w-[30vw] truncate block',
									element: link(taskArtifactsLink(artifactTaskId)),
								}),
							).children(
								taskLabel,
								TooltipContent(h, tooltip, { class: 'max-w-[600px]', children: [taskLabel] }),
							),
					})
				: pageTooltip('task-page', taskLabel, 'max-w-[30vw] truncate')
			return crumb(
				tasksLink(),
				BreadcrumbSeparator(h).key('task-separator'),
				BreadcrumbItem(h).key('task').children(taskCrumb),
				BreadcrumbSeparator(h).key('file-separator'),
				BreadcrumbItem(h)
					.key('file')
					.children(pageTooltip('file-name', artifact.file_name, 'max-w-[30vw] truncate')),
			)
		}

		if (segments[0] === 'admin' && segments[1] === 'users') {
			return pageOnly('Users')
		}

		if (segments[0] === 'admin' && segments[1] === 'invitations') {
			return pageOnly('Invitations')
		}

		if (segments[0] === 'settings') {
			return pageOnly('Settings')
		}

		return h.text('')
	},
})
