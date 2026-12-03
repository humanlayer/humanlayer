import { Component, type View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { AnyRouteMatch } from '@tanstack/react-router'

import { RootLayout } from '@/routes/__root.page'
import type { DraftRouteProps } from '@/routes/_app/sessions/draft.page'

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

const stringOf = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

const searchOf = (match: AnyRouteMatch): Readonly<Record<string, unknown>> => match.search

// The route components the router plugin code-split stay split: one chunk per page, loaded when its route first draws.
const AppLayout = Component.lazy('AppLayout', () =>
	import('@/routes/_app/route.page').then((module) => module.AppLayout),
)
const SettingsLayout = Component.lazy('SettingsLayout', () =>
	import('@/routes/settings/route.page').then((module) => module.SettingsLayout),
)
const CallbackPage = Component.lazy('CallbackPage', () =>
	import('@/routes/callback.page').then((module) => module.CallbackPage),
)
const HostsPage = Component.lazy('HostsPage', () => import('@/routes/hosts.page').then((module) => module.HostsPage))
const BillingReturnPage = Component.lazy('BillingReturnPage', () =>
	import('@/routes/billing/return.page').then((module) => module.BillingReturnPage),
)
const SharedArtifactPage = Component.lazy('SharedArtifactPage', () =>
	import('@/routes/shared/artifacts/$artifactId.page').then((module) => module.SharedArtifactPage),
)
const AppIndexRoute = Component.lazy('AppIndexRoute', () =>
	import('@/routes/_app/index.page').then((module) => module.AppIndexRoute),
)
const ArchivedSessionsRoute = Component.lazy('ArchivedSessionsRoute', () =>
	import('@/routes/_app/archive/sessions.page').then((module) => module.ArchivedSessionsRoute),
)
const ArchivedTasksRoute = Component.lazy('ArchivedTasksRoute', () =>
	import('@/routes/_app/archive/tasks.page').then((module) => module.ArchivedTasksRoute),
)
const ArtifactsRoute = Component.lazy('ArtifactsRoute', () =>
	import('@/routes/_app/artifacts.page').then((module) => module.ArtifactsRoute),
)
const BoardRoute = Component.lazy('BoardRoute', () =>
	import('@/routes/_app/board.page').then((module) => module.BoardRoute),
)
const PullRequestsRoute = Component.lazy('PullRequestsRoute', () =>
	import('@/routes/_app/pull-requests.page').then((module) => module.PullRequestsRoute),
)
const SigninPage = Component.lazy('SigninPage', () =>
	import('@/routes/_app/auth/signin.page').then((module) => module.SigninPage),
)
const SignoutPage = Component.lazy('SignoutPage', () =>
	import('@/routes/_app/auth/signout.page').then((module) => module.SignoutPage),
)
const OrganizationCreatePage = Component.lazy('OrganizationCreatePage', () =>
	import('@/routes/_app/auth/organizations/create.page').then((module) => module.OrganizationCreatePage),
)
const OrganizationSelectPage = Component.lazy('OrganizationSelectPage', () =>
	import('@/routes/_app/auth/organizations/select.page').then((module) => module.OrganizationSelectPage),
)
const SessionsIndexRoute = Component.lazy('SessionsIndexRoute', () =>
	import('@/routes/_app/sessions/index.page').then((module) => module.SessionsIndexRoute),
)
const SessionDetailPage = Component.lazy('SessionDetailPage', () =>
	import('@/routes/_app/sessions/$sessionId.page').then((module) => module.SessionDetailPage),
)
const DraftRoute = Component.lazy('DraftRoute', () =>
	import('@/routes/_app/sessions/draft.page').then((module) => module.DraftRoute),
)
const TaskDetailPage = Component.lazy('TaskDetailPage', () =>
	import('@/routes/_app/tasks/$taskId.page').then((module) => module.TaskDetailPage),
)
const NewTaskPage = Component.lazy('NewTaskPage', () =>
	import('@/routes/_app/tasks/new.page').then((module) => module.NewTaskPage),
)
const AccessRequestsRoute = Component.lazy('AccessRequestsRoute', () =>
	import('@/routes/settings/access-requests.page').then((module) => module.AccessRequestsRoute),
)
const AgentSettingsRoute = Component.lazy('AgentSettingsRoute', () =>
	import('@/routes/settings/agent.page').then((module) => module.AgentSettingsRoute),
)
const AgentSignInSettingsSection = Component.lazy('AgentSignInSettingsSection', () =>
	import('@/components/settings/AgentSignInSettingsSection').then((module) => module.AgentSignInSettingsSection),
)
const ArchivedSettingsRoute = Component.lazy('ArchivedSettingsRoute', () =>
	import('@/routes/settings/archived.page').then((module) => module.ArchivedSettingsRoute),
)
const BillingSettingsRoute = Component.lazy('BillingSettingsRoute', () =>
	import('@/routes/settings/billing.page').then((module) => module.BillingSettingsRoute),
)
const DaemonsSettingsRoute = Component.lazy('DaemonsSettingsRoute', () =>
	import('@/routes/settings/daemons.page').then((module) => module.DaemonsSettingsRoute),
)
const DiagnosticsSettingsRoute = Component.lazy('DiagnosticsSettingsRoute', () =>
	import('@/routes/settings/diagnostics.page').then((module) => module.DiagnosticsSettingsRoute),
)
const ExperimentsSettingsRoute = Component.lazy('ExperimentsSettingsRoute', () =>
	import('@/routes/settings/experiments.page').then((module) => module.ExperimentsSettingsRoute),
)
const GeneralSettingsSection = Component.lazy('GeneralSettingsSection', () =>
	import('@/components/settings/GeneralSettingsSection').then((module) => module.GeneralSettingsSection),
)
const GitSettingsRoute = Component.lazy('GitSettingsRoute', () =>
	import('@/routes/settings/git.page').then((module) => module.GitSettingsRoute),
)
const KeybindingsSettingsRoute = Component.lazy('KeybindingsSettingsRoute', () =>
	import('@/routes/settings/keybindings.page').then((module) => module.KeybindingsSettingsRoute),
)
const PersonalAccessTokensSettingsSection = Component.lazy('PersonalAccessTokensSettingsSection', () =>
	import('@/components/settings/PersonalAccessTokensSettingsSection').then(
		(module) => module.PersonalAccessTokensSettingsSection,
	),
)
const ProjectSettingsPage = Component.lazy('ProjectSettingsPage', () =>
	import('@/components/projects/ProjectSettingsPage').then((module) => module.ProjectSettingsPage),
)
const SyncSettingsRoute = Component.lazy('SyncSettingsRoute', () =>
	import('@/routes/settings/sync.page').then((module) => module.SyncSettingsRoute),
)
const TipsSettingsRoute = Component.lazy('TipsSettingsRoute', () =>
	import('@/routes/settings/tips.page').then((module) => module.TipsSettingsRoute),
)
const UpdatesSettingsRoute = Component.lazy('UpdatesSettingsRoute', () =>
	import('@/routes/settings/updates.page').then((module) => module.UpdatesSettingsRoute),
)
const UsersSettingsRoute = Component.lazy('UsersSettingsRoute', () =>
	import('@/routes/settings/users.page').then((module) => module.UsersSettingsRoute),
)
const ProjectCreateRoute = Component.lazy('ProjectCreateRoute', () =>
	import('@/routes/settings/projects_.new.page').then((module) => module.ProjectCreateRoute),
)

// A layout route that draws nothing of its own (React's `<Outlet />`), and a route that only redirects in `beforeLoad`.
const passthrough: RouteDraw = (h, { outlet }) => outlet(h)
const nothing: RouteDraw = () => null

/**
 * The one table from route id to the port that draws it: one entry per route of `routeTree.gen.ts`, `__root__` included
 * (a test compares it with the generated tree). A layout draws the next match's page in its `outlet` slot; a page that
 * took `Route.useSearch()` as props gets the match's search here. Every page is keyed by its route id.
 */
export const routeDraws: ReadonlyMap<string, RouteDraw> = new Map<string, RouteDraw>([
	['__root__', (h, { outlet }) => RootLayout(h, { key: '__root__', props: { outlet } })],
	[
		'/_app',
		(h, { outlet, fallback }) => AppLayout(h, { key: '/_app', props: {}, slots: { outlet: outlet(h) }, fallback }),
	],
	[
		'/settings',
		(h, { outlet, fallback }) =>
			SettingsLayout(h, { key: '/settings', props: {}, slots: { outlet: outlet(h) }, fallback }),
	],
	['/callback', (h, { fallback }) => CallbackPage(h, { key: '/callback', props: {}, fallback })],
	['/hosts', (h, { fallback }) => HostsPage(h, { key: '/hosts', props: {}, fallback })],
	[
		'/billing/return',
		(h, { match, fallback }) => {
			const search = searchOf(match)
			return BillingReturnPage(h, {
				key: '/billing/return',
				props: { search: { billing: stringOf(search.billing), billing_error: stringOf(search.billing_error) } },
				fallback,
			})
		},
	],
	[
		'/shared/artifacts/$artifactId',
		(h, { fallback }) => SharedArtifactPage(h, { key: '/shared/artifacts/$artifactId', props: {}, fallback }),
	],
	['/_app/', (h, { fallback }) => AppIndexRoute(h, { key: '/_app/', props: {}, fallback })],
	['/_app/archive', passthrough],
	[
		'/_app/archive/sessions',
		(h, { fallback }) => ArchivedSessionsRoute(h, { key: '/_app/archive/sessions', props: {}, fallback }),
	],
	[
		'/_app/archive/tasks',
		(h, { fallback }) => ArchivedTasksRoute(h, { key: '/_app/archive/tasks', props: {}, fallback }),
	],
	['/_app/artifacts', (h, { fallback }) => ArtifactsRoute(h, { key: '/_app/artifacts', props: {}, fallback })],
	['/_app/board', (h, { fallback }) => BoardRoute(h, { key: '/_app/board', props: {}, fallback })],
	[
		'/_app/pull-requests',
		(h, { fallback }) => PullRequestsRoute(h, { key: '/_app/pull-requests', props: {}, fallback }),
	],
	[
		'/_app/auth/signin',
		(h, { match, fallback }) => {
			const search = searchOf(match)
			return SigninPage(h, {
				key: '/_app/auth/signin',
				props: { context: stringOf(search.context), organizationId: stringOf(search.organizationId) },
				fallback,
			})
		},
	],
	['/_app/auth/signout', (h, { fallback }) => SignoutPage(h, { key: '/_app/auth/signout', props: {}, fallback })],
	[
		'/_app/auth/organizations/create',
		(h, { fallback }) => OrganizationCreatePage(h, { key: '/_app/auth/organizations/create', props: {}, fallback }),
	],
	[
		'/_app/auth/organizations/select',
		(h, { fallback }) => OrganizationSelectPage(h, { key: '/_app/auth/organizations/select', props: {}, fallback }),
	],
	['/_app/context-shards/', nothing],
	['/_app/sessions', passthrough],
	['/_app/sessions/', (h, { fallback }) => SessionsIndexRoute(h, { key: '/_app/sessions/', props: {}, fallback })],
	[
		'/_app/sessions/$sessionId',
		(h, { fallback }) => SessionDetailPage(h, { key: '/_app/sessions/$sessionId', props: {}, fallback }),
	],
	[
		'/_app/sessions/draft',
		(h, { match, fallback }) =>
			DraftRoute(h, {
				key: '/_app/sessions/draft',
				// SAFETY: `validateSearch` of the draft route (`DraftSearchSchema`) produced the match's search.
				props: searchOf(match) as typeof DraftRouteProps.Type,
				fallback,
			}),
	],
	['/_app/tasks', passthrough],
	[
		'/_app/tasks/$taskId',
		(h, { fallback }) => TaskDetailPage(h, { key: '/_app/tasks/$taskId', props: {}, fallback }),
	],
	['/_app/tasks/new', (h, { fallback }) => NewTaskPage(h, { key: '/_app/tasks/new', props: {}, fallback })],
	['/settings/', nothing],
	[
		'/settings/access-requests',
		(h, { fallback }) => AccessRequestsRoute(h, { key: '/settings/access-requests', props: {}, fallback }),
	],
	['/settings/agent', (h, { fallback }) => AgentSettingsRoute(h, { key: '/settings/agent', props: {}, fallback })],
	[
		'/settings/agent-sign-in',
		(h, { fallback }) => AgentSignInSettingsSection(h, { key: '/settings/agent-sign-in', props: {}, fallback }),
	],
	[
		'/settings/archived',
		(h, { fallback }) => ArchivedSettingsRoute(h, { key: '/settings/archived', props: {}, fallback }),
	],
	[
		'/settings/billing',
		(h, { fallback }) => BillingSettingsRoute(h, { key: '/settings/billing', props: {}, fallback }),
	],
	[
		'/settings/daemons',
		(h, { fallback }) => DaemonsSettingsRoute(h, { key: '/settings/daemons', props: {}, fallback }),
	],
	['/settings/device-setup', nothing],
	[
		'/settings/diagnostics',
		(h, { fallback }) => DiagnosticsSettingsRoute(h, { key: '/settings/diagnostics', props: {}, fallback }),
	],
	[
		'/settings/experiments',
		(h, { fallback }) => ExperimentsSettingsRoute(h, { key: '/settings/experiments', props: {}, fallback }),
	],
	[
		'/settings/general',
		(h, { fallback }) => GeneralSettingsSection(h, { key: '/settings/general', props: {}, fallback }),
	],
	['/settings/git', (h, { fallback }) => GitSettingsRoute(h, { key: '/settings/git', props: {}, fallback })],
	[
		'/settings/keybindings',
		(h, { fallback }) => KeybindingsSettingsRoute(h, { key: '/settings/keybindings', props: {}, fallback }),
	],
	[
		'/settings/personal-access-tokens',
		(h, { fallback }) =>
			PersonalAccessTokensSettingsSection(h, { key: '/settings/personal-access-tokens', props: {}, fallback }),
	],
	[
		'/settings/projects',
		(h, { fallback }) => ProjectSettingsPage(h, { key: '/settings/projects', props: {}, fallback }),
	],
	[
		'/settings/projects_/new',
		(h, { match, fallback }) => {
			const { onboarding } = searchOf(match)
			return ProjectCreateRoute(h, {
				key: '/settings/projects_/new',
				props: { onboarding: typeof onboarding === 'boolean' ? onboarding : undefined },
				fallback,
			})
		},
	],
	['/settings/sync', (h, { fallback }) => SyncSettingsRoute(h, { key: '/settings/sync', props: {}, fallback })],
	['/settings/tips', (h, { fallback }) => TipsSettingsRoute(h, { key: '/settings/tips', props: {}, fallback })],
	[
		'/settings/updates',
		(h, { fallback }) => UpdatesSettingsRoute(h, { key: '/settings/updates', props: {}, fallback }),
	],
	['/settings/users', (h, { fallback }) => UsersSettingsRoute(h, { key: '/settings/users', props: {}, fallback })],
])
