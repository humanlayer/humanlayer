import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { SidebarSectionHeader } from '@humanlayer/ui/components/sidebar/SidebarSectionHeader.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import { Plus } from 'lucide'

import { CreateProjectDialog } from '@/components/launcher-v3/CreateProjectDialog.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import {
	createProjectSidebarStore,
	type ProjectSidebarOrder,
	type ProjectSidebarStore,
} from '@/hooks/stores/projectSidebarStore'
import { useUnreadStore } from '@/hooks/stores/unreadStore'

import { CreateProjectPrompt } from './CreateProjectPrompt.ui'
import { deriveProjectSidebar, layoutProjectSidebar } from './derive-project-sidebar'
import { ProjectSidebarExtras, ProjectSidebarReadNotice } from './ProjectSidebarExtras.ui'
import { ProjectSidebarFrame } from './ProjectSidebarFrame.ui'
import { ProjectSidebarGroup } from './ProjectSidebarGroup.ui'
import { ProjectSidebarArchiveSync, ProjectSidebarOrderSnapshot } from './ProjectSidebarOrderSync.ui'
import { type ProjectSidebarBase, projectSidebarBaseStream, projectSidebarDataOf } from './useProjectSidebarData.ui'
import {
	launchingTaskIdsOf,
	type ProjectSidebarWorkspaces,
	projectSidebarWorkspacesStream,
	workspaceTaskIdsOf,
} from './useProjectSidebarWorkspaces.ui'

const ScopedMessage = UiSchema.TaggedEnum({
	ChangedSidebarBase: { base: opaque<ProjectSidebarBase>() },
	ChangedWorkspaces: { workspaces: opaque<ProjectSidebarWorkspaces>() },
	ChangedOrder: { order: opaque<ProjectSidebarOrder>() },
	ClickedCreateProject: {},
	RequestedCreateProjectFromPrompt: {},
	RequestedCloseCreateProjectDialog: {},
	RequestedToggleProjectGroup: { id: Schema.String },
	ClickedRetry: {},
})

const RetryRead = Command.make(
	'app/project-sidebar/RetryRead',
	{ args: { retry: opaque<() => void>() } },
	({ retry }) =>
		Effect.sync(() => {
			retry()
		}).pipe(Effect.as(Component.noop)),
)

// What `useProjectSidebarData` returned before its queries had rows: nothing loaded, nothing failed.
const emptyBase = (): ProjectSidebarBase => ({
	tasks: [],
	sessions: [],
	unread: useUnreadStore.getState().unreadSessionIds,
	projects: [],
	projectsState: 'pending',
	standaloneSessions: [],
	legacySetup: new Set<string>(),
	isReady: false,
	error: false,
	retryProjects: () => undefined,
})

// The sessions that belong to a task, which is all that `launchingTaskIdsOf` looks for.
const launchableSessions = (base: ProjectSidebarBase | null) =>
	(base?.sessions ?? []).flatMap((session) =>
		session.taskId === null ? [] : [{ taskId: session.taskId, sessionStatus: session.sessionStatus }],
	)

const ids = (key: string): string[] => (key === '' ? [] : key.split(','))

const ScopedDef = Html.component({
	name: 'ScopedProjectSidebar',
	props: Schema.Struct({ userId: Schema.String, organizationId: Schema.String }),
	model: Schema.Struct({
		store: opaque<ProjectSidebarStore>(),
		order: opaque<ProjectSidebarOrder>(),
		// `useProjectSidebarData(userId)`'s two reads; `null` / `undefined` until each reports.
		base: Schema.NullOr(opaque<ProjectSidebarBase>()),
		workspaces: opaque<ProjectSidebarWorkspaces | undefined>(),
		collapsed: Schema.Array(Schema.String),
		createOpen: Schema.Boolean,
	}),
	message: ScopedMessage,
	restore: false,
})

// The project sidebar of one user in one organization: the frame, the "Your projects" header, the project groups and
// the sections after them. Draw it as `ScopedProjectSidebar(h, { key: `${organizationId}:${userId}`, props: { userId, organizationId } })`.
const ScopedProjectSidebar = ScopedDef.make({
	init: ({ props }) => {
		const store = createProjectSidebarStore(props.userId, props.organizationId)
		return {
			store,
			order: store.getState().order,
			base: null,
			workspaces: undefined,
			collapsed: [],
			createOpen: false,
		}
	},
	update: {
		ChangedSidebarBase: ($, { base }) => $.evolve({ base }),
		ChangedWorkspaces: ($, { workspaces }) => $.evolve({ workspaces }),
		ChangedOrder: ($, { order }) => $.evolve({ order }),
		ClickedCreateProject: ($) => $.evolve({ createOpen: true }),
		RequestedCreateProjectFromPrompt: ($) => $.evolve({ createOpen: true }),
		RequestedCloseCreateProjectDialog: ($) => $.evolve({ createOpen: false }),
		RequestedToggleProjectGroup: ($, { id }) =>
			$.evolve({
				collapsed: (previous) =>
					previous.includes(id) ? previous.filter((candidate) => candidate !== id) : [...previous, id],
			}),
		ClickedRetry: ($) =>
			$.run(
				RetryRead.make({
					retry: projectSidebarDataOf($.model.base ?? emptyBase(), $.model.workspaces).retry,
				}),
			),
	},
	subscriptions: ({ props, model }) => [
		Subscription.make(
			'order',
			zustandStream(model.store, (state) => state.order).pipe(
				Stream.map((order) => ScopedMessage.ChangedOrder({ order })),
			),
		),
		Subscription.make('sidebar-data', [props.userId], ([userId]) =>
			projectSidebarBaseStream(userId).pipe(Stream.map((base) => ScopedMessage.ChangedSidebarBase({ base }))),
		),
		Subscription.make(
			'workspaces',
			[
				workspaceTaskIdsOf(model.base?.tasks ?? []).join(','),
				launchingTaskIdsOf(launchableSessions(model.base)).join(','),
			],
			([taskIds, launching]) =>
				projectSidebarWorkspacesStream(ids(taskIds), ids(launching)).pipe(
					Stream.map((workspaces) => ScopedMessage.ChangedWorkspaces({ workspaces })),
				),
		),
	],
	view: (h, model) => {
		const { store, order } = model
		const data = projectSidebarDataOf(model.base ?? emptyBase(), model.workspaces)
		const collapsed = new Set(model.collapsed)
		const derived = deriveProjectSidebar({ ...data, order })
		// Cached metadata stays useful during refetch errors. Unresolved relations must not
		// classify projects as empty, but must not hide already resolved task groups either.
		const layout = layoutProjectSidebar(
			data.isReady ? derived.groups : [],
			data.isReady && data.projectsState === 'ready' && !derived.pendingRelations && !derived.failedRelations
				? derived.emptyProjects
				: [],
			data.projects,
			order,
		)
		const groups = layout.groups
		const visibleTasks = groups.filter((group) => !collapsed.has(group.id)).flatMap((group) => group.tasks)
		// Only observe resolved groups. A pending read cannot mutate saved order or assign a task to Other.
		const snapshot = groups
			.filter((group) => group.project || group.id === 'other')
			.map((group) => ({ id: group.id, taskIds: group.tasks.map((task) => task.id) }))
		const projectIds = groups.filter((group) => group.project).map((group) => group.id)

		return ProjectSidebarFrame(h, {
			props: { tasks: visibleTasks, standaloneSessions: data.standaloneSessions },
			slots: {
				children: [
					ProjectSidebarArchiveSync(h, { props: { store } }),
					ProjectSidebarOrderSnapshot(h, {
						key: JSON.stringify(snapshot),
						props: { store, groups: snapshot },
					}),
					h.div.class('flex items-center pr-3').children(
						SidebarSectionHeader(h, { icon: 'projects', label: 'Your projects' }),
						Tooltip(h, {
							props: { side: 'right' },
							view: (tooltip) =>
								TooltipTrigger(
									tooltip,
									Button(h, {
										variant: 'ghost',
										size: 'icon',
										class: 'ml-auto size-6 text-muted-foreground hover:text-accent',
									})
										.attr('aria-label', 'Create a project')
										.on('click', ScopedMessage.ClickedCreateProject()),
								).children(
									Icon(h, 'Plus', Plus, { class: 'size-3' }),
									TooltipContent(h, tooltip, { children: ['Create a project'] }),
								),
						}),
					),
					CreateProjectDialog(h, {
						props: { open: model.createOpen },
						onEmit: {
							RequestedClose: () => ScopedMessage.RequestedCloseCreateProjectDialog(),
							Created: () => undefined,
						},
					}),
					ProjectSidebarReadNotice(h, {
						error: Boolean(data.error),
						ready: data.isReady,
						projectsPending: data.projectsState === 'pending',
						workspaceError: derived.failedRelations || data.workspaceError,
						retry: ScopedMessage.ClickedRetry(),
					}),
					data.projectsState === 'ready' && !data.error && !data.projects.some((project) => !project.archived)
						? CreateProjectPrompt(h, {
								props: {},
								onEmit: { RequestedCreate: () => ScopedMessage.RequestedCreateProjectFromPrompt() },
							})
						: null,
					...groups.map((group) =>
						ProjectSidebarGroup(h, {
							key: group.id,
							props: { group, projectIds, store, open: !collapsed.has(group.id) },
							onEmit: {
								RequestedToggle: () => ScopedMessage.RequestedToggleProjectGroup({ id: group.id }),
							},
						}),
					),
					data.isReady && !data.error && groups.length === 0
						? h.p
								.class('p-3 text-xs text-muted-foreground')
								.children('No active tasks. Create a task to get started.')
						: null,
					...ProjectSidebarExtras(h, {
						standaloneSessions: data.standaloneSessions,
						emptyProjects: layout.emptyProjects,
					}),
				],
			},
		})
	},
})

const ProjectSidebarV2Message = UiSchema.TaggedEnum({
	ChangedAuth: { userId: Schema.NullOr(Schema.String), organizationId: Schema.NullOr(Schema.String) },
})

const authOf = () => {
	const auth = hasBridge(AuthBridge) ? readBridge(AuthBridge) : undefined
	return { userId: auth?.user?.id ?? null, organizationId: auth?.organizationId ?? null }
}

// The project-grouped sidebar of the signed-in user. It draws nothing until there is a user and an organization, and
// starts over for another user or organization. Draw it as `ProjectSidebarV2(h, { props: {} })`.
export const ProjectSidebarV2 = Html.component({
	name: 'ProjectSidebarV2',
	props: Schema.Struct({}),
	model: Schema.Struct({ userId: Schema.NullOr(Schema.String), organizationId: Schema.NullOr(Schema.String) }),
	message: ProjectSidebarV2Message,
	restore: false,
}).make({
	init: () => authOf(),
	update: { ChangedAuth: ($, { userId, organizationId }) => $.evolve({ userId, organizationId }) },
	subscriptions: () => [
		Subscription.make(
			'auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) =>
					ProjectSidebarV2Message.ChangedAuth({
						userId: auth.user?.id ?? null,
						organizationId: auth.organizationId ?? null,
					}),
				),
			),
		),
	],
	view: (h, { userId, organizationId }) => {
		if (userId === null || organizationId === null) {
			return h.text('')
		}
		return ScopedProjectSidebar(h, {
			key: `${organizationId}:${userId}`,
			props: { userId, organizationId },
		})
	},
})
