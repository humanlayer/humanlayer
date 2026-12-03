import { Component, type View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { AnyRouteMatch } from '@tanstack/react-router'

import { RootLayout } from '@/routes/__root.page'

import type { Render } from './render'

// What the router matched for one route, and what the page of that route draws around itself: the page of the next
// match (`outlet`, drawn with the `h` of the view that places it) and the view a failing page shows (`fallback`).
export interface RouteDrawInput<Msg> {
	readonly match: AnyRouteMatch
	readonly outlet: Render
	readonly fallback: (result: Component.Lazy.Result) => View.Content<Msg, never>
}

export type RouteDraw = <Msg>(
	h: Html.H<Msg>,
	input: RouteDrawInput<Msg>,
) => View.Content<Msg, Component.Shared.Any> | null

// The route components the router plugin code-split (`autoCodeSplitting`) stay split: one chunk per page, loaded when
// its route first draws.
const ArtifactsRoute = Component.lazy('ArtifactsRoute', () =>
	import('@/routes/artifacts/route.page').then((module) => module.ArtifactsRoute),
)
const TasksRoute = Component.lazy('TasksRoute', () =>
	import('@/routes/tasks/route.page').then((module) => module.TasksRoute),
)
const TasksTaskIdRoute = Component.lazy('TasksTaskIdRoute', () =>
	import('@/routes/tasks/$taskId/route.page').then((module) => module.TasksTaskIdRoute),
)
const IndexRoute = Component.lazy('IndexRoute', () => import('@/routes/index.page').then((module) => module.IndexRoute))
const InstallRoute = Component.lazy('InstallRoute', () =>
	import('@/routes/install.page').then((module) => module.InstallRoute),
)
const MetricsRoute = Component.lazy('MetricsRoute', () =>
	import('@/routes/metrics.page').then((module) => module.MetricsRoute),
)
const SettingsRoute = Component.lazy('SettingsRoute', () =>
	import('@/routes/settings.page').then((module) => module.SettingsRoute),
)
const AdvancedMetricsRoute = Component.lazy('AdvancedMetricsRoute', () =>
	import('@/routes/admin/advanced-metrics.page').then((module) => module.AdvancedMetricsRoute),
)
const AdminInvitationsRoute = Component.lazy('AdminInvitationsRoute', () =>
	import('@/routes/admin/invitations.page').then((module) => module.AdminInvitationsRoute),
)
const AdminUsersRoute = Component.lazy('AdminUsersRoute', () =>
	import('@/routes/admin/users.page').then((module) => module.AdminUsersRoute),
)
// `/artifacts/` and `/tasks/` both draw the tasks list.
const TasksListPage = Component.lazy('TasksListPage', () =>
	import('@/components/TasksListPage').then((module) => module.TasksListPage),
)
const ArtifactsArtifactIdRoute = Component.lazy('ArtifactsArtifactIdRoute', () =>
	import('@/routes/artifacts/$artifactId.page').then((module) => module.ArtifactsArtifactIdRoute),
)
const AuthCallbackRoute = Component.lazy('AuthCallbackRoute', () =>
	import('@/routes/auth/callback.page').then((module) => module.AuthCallbackRoute),
)
const AuthSigninRoute = Component.lazy('AuthSigninRoute', () =>
	import('@/routes/auth/signin.page').then((module) => module.AuthSigninRoute),
)
const ConnectProviderRoute = Component.lazy('ConnectProviderRoute', () =>
	import('@/routes/connect/$provider.page').then((module) => module.ConnectProviderRoute),
)
const OrganizationsCreateRoute = Component.lazy('OrganizationsCreateRoute', () =>
	import('@/routes/organizations/create.page').then((module) => module.OrganizationsCreateRoute),
)
const OrganizationsJoinRoute = Component.lazy('OrganizationsJoinRoute', () =>
	import('@/routes/organizations/join.page').then((module) => module.OrganizationsJoinRoute),
)
const OrganizationsSelectRoute = Component.lazy('OrganizationsSelectRoute', () =>
	import('@/routes/organizations/select.page').then((module) => module.OrganizationsSelectRoute),
)
const DeepSessionsSessionIdRoute = Component.lazy('DeepSessionsSessionIdRoute', () =>
	import('@/routes/deep/sessions/$sessionId.page').then((module) => module.DeepSessionsSessionIdRoute),
)
const DeepTasksTaskIdRoute = Component.lazy('DeepTasksTaskIdRoute', () =>
	import('@/routes/deep/tasks/$taskId.page').then((module) => module.DeepTasksTaskIdRoute),
)
const SharedArtifactsArtifactIdRoute = Component.lazy('SharedArtifactsArtifactIdRoute', () =>
	import('@/routes/shared/artifacts/$artifactId.page').then((module) => module.SharedArtifactsArtifactIdRoute),
)
const TasksTaskIdArtifactsRoute = Component.lazy('TasksTaskIdArtifactsRoute', () =>
	import('@/routes/tasks/$taskId/artifacts.page').then((module) => module.TasksTaskIdArtifactsRoute),
)

/**
 * The one table from route id to the port that draws it: one entry per route of `routeTree.gen.ts`, `__root__` included
 * (a test compares it with the generated tree). A layout draws the next match's page in its `outlet` slot. Every page is
 * keyed by its route id: no route sets `remountDeps`, so React kept a page mounted while only its params changed. The
 * pages read their search and path params from the router themselves.
 */
export const routeDraws: ReadonlyMap<string, RouteDraw> = new Map<string, RouteDraw>([
	['__root__', (h, { outlet }) => RootLayout(h, { key: '__root__', props: { outlet } })],
	['/', (h, { fallback }) => IndexRoute(h, { key: '/', props: {}, fallback })],
	[
		'/artifacts',
		(h, { outlet, fallback }) =>
			ArtifactsRoute(h, { key: '/artifacts', props: {}, slots: { outlet: outlet(h) }, fallback }),
	],
	['/install', (h, { fallback }) => InstallRoute(h, { key: '/install', props: {}, fallback })],
	['/metrics', (h, { fallback }) => MetricsRoute(h, { key: '/metrics', props: {}, fallback })],
	['/settings', (h, { fallback }) => SettingsRoute(h, { key: '/settings', props: {}, fallback })],
	[
		'/tasks',
		(h, { outlet, fallback }) =>
			TasksRoute(h, { key: '/tasks', props: {}, slots: { outlet: outlet(h) }, fallback }),
	],
	[
		'/admin/advanced-metrics',
		(h, { fallback }) => AdvancedMetricsRoute(h, { key: '/admin/advanced-metrics', props: {}, fallback }),
	],
	[
		'/admin/invitations',
		(h, { fallback }) => AdminInvitationsRoute(h, { key: '/admin/invitations', props: {}, fallback }),
	],
	['/admin/users', (h, { fallback }) => AdminUsersRoute(h, { key: '/admin/users', props: {}, fallback })],
	['/artifacts/', (h, { fallback }) => TasksListPage(h, { key: '/artifacts/', props: {}, fallback })],
	[
		'/artifacts/$artifactId',
		(h, { fallback }) => ArtifactsArtifactIdRoute(h, { key: '/artifacts/$artifactId', props: {}, fallback }),
	],
	['/auth/callback', (h, { fallback }) => AuthCallbackRoute(h, { key: '/auth/callback', props: {}, fallback })],
	['/auth/signin', (h, { fallback }) => AuthSigninRoute(h, { key: '/auth/signin', props: {}, fallback })],
	[
		'/connect/$provider',
		(h, { fallback }) => ConnectProviderRoute(h, { key: '/connect/$provider', props: {}, fallback }),
	],
	[
		'/organizations/create',
		(h, { fallback }) => OrganizationsCreateRoute(h, { key: '/organizations/create', props: {}, fallback }),
	],
	[
		'/organizations/join',
		(h, { fallback }) => OrganizationsJoinRoute(h, { key: '/organizations/join', props: {}, fallback }),
	],
	[
		'/organizations/select',
		(h, { fallback }) => OrganizationsSelectRoute(h, { key: '/organizations/select', props: {}, fallback }),
	],
	['/tasks/', (h, { fallback }) => TasksListPage(h, { key: '/tasks/', props: {}, fallback })],
	[
		'/tasks/$taskId',
		(h, { outlet, fallback }) =>
			TasksTaskIdRoute(h, { key: '/tasks/$taskId', props: {}, slots: { outlet: outlet(h) }, fallback }),
	],
	[
		'/deep/sessions/$sessionId',
		(h, { fallback }) => DeepSessionsSessionIdRoute(h, { key: '/deep/sessions/$sessionId', props: {}, fallback }),
	],
	[
		'/deep/tasks/$taskId',
		(h, { fallback }) => DeepTasksTaskIdRoute(h, { key: '/deep/tasks/$taskId', props: {}, fallback }),
	],
	[
		'/shared/artifacts/$artifactId',
		(h, { fallback }) =>
			SharedArtifactsArtifactIdRoute(h, { key: '/shared/artifacts/$artifactId', props: {}, fallback }),
	],
	[
		'/tasks/$taskId/artifacts',
		(h, { fallback }) => TasksTaskIdArtifactsRoute(h, { key: '/tasks/$taskId/artifacts', props: {}, fallback }),
	],
])
