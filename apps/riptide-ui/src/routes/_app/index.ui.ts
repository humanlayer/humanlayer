import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema, Stream } from 'effect'

import { sessionsSearchSchema, type SessionsRouteTab } from '@/components/sessions-page/sessionsRoute'
import { SessionsRoutePage } from '@/components/sessions-page/SessionsRoutePage.ui'
import { readRouter, searchParamStream } from '@/effect-ui/router.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { minimalistLayoutOf, minimalistLayoutStream } from '@/hooks/use-minimalist-layout.ui'
import { NewTask } from '@/minimalist/components/NewTask.ui'

const AppIndexRouteMessage = UiSchema.TaggedEnum({
	ChangedTab: { tab: opaque<SessionsRouteTab>() },
	ChangedTask: { task: Schema.UndefinedOr(Schema.String) },
	ChangedProject: { project: Schema.UndefinedOr(Schema.String) },
	ChangedDirectory: { dir: Schema.UndefinedOr(Schema.String) },
	ChangedHost: { host: Schema.UndefinedOr(Schema.String) },
	ChangedMinimalistLayout: { minimalist: Schema.Boolean },
})

// The route's `validateSearch` result for `tab`: a value the schema does not know reads as none.
const tabOf = (value: unknown): SessionsRouteTab => {
	const parsed = sessionsSearchSchema.shape.tab.safeParse(value)
	return parsed.success ? parsed.data : undefined
}

const stringOf = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

// The page of `/_app/`: the minimalist home, where `project`, `dir` and `host` preselect where a task launches, or the
// sessions list of the standard layout. Draw it as `AppIndexRoute(h, { props: {} })` where the router bridge is
// published, under a `UiProvider` in the minimalist layout.
export const AppIndexRoute = Html.component({
	name: 'AppIndexRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({
		tab: opaque<SessionsRouteTab>(),
		task: Schema.UndefinedOr(Schema.String),
		project: Schema.UndefinedOr(Schema.String),
		dir: Schema.UndefinedOr(Schema.String),
		host: Schema.UndefinedOr(Schema.String),
		minimalist: Schema.Boolean,
	}),
	message: AppIndexRouteMessage,
	restore: false,
}).make({
	init: () => {
		const { location } = readRouter().state
		// SAFETY: the router parses search params into an object, as `Route.useSearch()` assumed.
		const search = location.search as Readonly<Record<string, unknown>>
		return {
			tab: tabOf(search.tab),
			task: stringOf(search.task),
			project: stringOf(search.project),
			dir: stringOf(search.dir),
			host: stringOf(search.host),
			minimalist: minimalistLayoutOf(useSettingsStore.getState().minimalistUiEnabled, location),
		}
	},
	update: {
		ChangedTab: ($, { tab }) => $.evolve({ tab }),
		ChangedTask: ($, { task }) => $.evolve({ task }),
		ChangedProject: ($, { project }) => $.evolve({ project }),
		ChangedDirectory: ($, { dir }) => $.evolve({ dir }),
		ChangedHost: ($, { host }) => $.evolve({ host }),
		ChangedMinimalistLayout: ($, { minimalist }) => $.evolve({ minimalist }),
	},
	subscriptions: () => [
		Subscription.make(
			'tab',
			searchParamStream('tab').pipe(Stream.map((tab) => AppIndexRouteMessage.ChangedTab({ tab: tabOf(tab) }))),
		),
		Subscription.make(
			'task',
			searchParamStream('task').pipe(
				Stream.map((task) => AppIndexRouteMessage.ChangedTask({ task: stringOf(task) })),
			),
		),
		Subscription.make(
			'project',
			searchParamStream('project').pipe(
				Stream.map((project) => AppIndexRouteMessage.ChangedProject({ project: stringOf(project) })),
			),
		),
		Subscription.make(
			'dir',
			searchParamStream('dir').pipe(
				Stream.map((dir) => AppIndexRouteMessage.ChangedDirectory({ dir: stringOf(dir) })),
			),
		),
		Subscription.make(
			'host',
			searchParamStream('host').pipe(
				Stream.map((host) => AppIndexRouteMessage.ChangedHost({ host: stringOf(host) })),
			),
		),
		Subscription.make(
			'minimalist',
			minimalistLayoutStream().pipe(
				Stream.map((minimalist) => AppIndexRouteMessage.ChangedMinimalistLayout({ minimalist })),
			),
		),
	],
	view: (h, { tab, task, project, dir, host, minimalist }) =>
		minimalist
			? NewTask(h, {
					key: task ?? project ?? dir ?? 'new',
					props: { existingTaskId: task, projectId: project, directory: dir, hostId: host },
				})
			: SessionsRoutePage(h, { props: { tab, routeTo: '/' } }),
})
