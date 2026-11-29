import type { Html } from '@effect/ui/html'
import type { Session } from '@humanlayer/db/tables/sessions'
import type { Task } from '@humanlayer/db/tables/tasks'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Stream } from 'effect'
import type { IconNode } from 'lucide'
import {
	Archive,
	ArrowRightLeft,
	Bell,
	BellDot,
	Cpu,
	FileText,
	FolderGit2,
	GitFork,
	GitPullRequest,
	Keyboard,
	LayoutTemplate,
	Link2,
	ListPlus,
	Minimize2,
	Monitor,
	Moon,
	PanelLeft,
	RefreshCw,
	Settings,
	Shield,
	SquareArrowOutUpRight,
	SquarePen,
	Sun,
} from 'lucide'
import { toast } from 'sonner'

import { navigate, pathnameStream, pathParamStream, searchParamStream } from '@/effect-ui/router.ui'
import { type EditorType, useSettingsStore } from '@/hooks/stores/settingsStore'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'
import { localHostIdStream } from '@/hooks/use-colocated.ui'
import { toggleMinimalistLayout } from '@/hooks/use-minimalist-layout.ui'
import { signedInTaskPermissionsStream } from '@/hooks/useTaskPermissions.ui'
import { openInEditor } from '@/integrations/desktop/editor'
import { isElectron, isTauri } from '@/lib/utils'
import {
	isGrantedPrompter,
	multiplayerPromptingEnabledStream,
	sessionAccessOf,
	sessionTaskOf,
	sharingClockStream,
	sharingWindowKeys,
} from '@/minimalist/lib/access.ui'
import { artifactName, isAttachment, isPromptArtifact } from '@/minimalist/lib/artifacts'
import { buildTaskTree, type HostRow, type RecentArtifact, settingUpTaskIds, type TaskRow } from '@/minimalist/lib/data'
import {
	allSessionsStream,
	archivedProjectsStream,
	hostRowStream,
	hostViewOf,
	openTaskIdFromRoute,
	projectsStream,
	recentArtifactsOf,
	recentArtifactsStream,
	resumeCheckStream,
	sessionOf,
	sessionStream,
	taskOf,
	taskRowStream,
	taskSessionsStream,
	taskTreeTasksStream,
	workspaceProjectsStream,
	workspaceTaskIdsKey,
} from '@/minimalist/lib/data.ui'
import { formatAgo, toMs } from '@/minimalist/lib/format'
import { hostClockStream } from '@/minimalist/lib/host-clock.ui'
import { AGENT_NAMES, modelCatalog, pickModel, sessionSettings } from '@/minimalist/lib/models'
import { matchActions } from '@/minimalist/lib/palette'
import { phaseOf } from '@/minimalist/lib/phases'
import { contextPercent } from '@/minimalist/lib/send'
import { askAgentEffect } from '@/minimalist/lib/send.ui'
import { changeSessionSettings, sessionHandoffBlocked } from '@/minimalist/lib/session-settings.ui'
import { shortcutHint } from '@/minimalist/lib/shortcuts'
import { isBusy, PERMISSION_MODES } from '@/minimalist/lib/status'
import { openInTaskEffect } from '@/minimalist/lib/thread-panel.ui'
import { requestThread } from '@/minimalist/lib/thread-requests'
import type { ThemePreference } from '@/minimalist/lib/ui-state'
import { UiStateMessage } from '@/minimalist/lib/ui-state.ui'
import { archiveTarget } from '@/minimalist/lib/use-archive.ui'
import { copyText } from '@/minimalist/lib/use-copy.ui'
import { markTaskUnreadEffect } from '@/minimalist/lib/use-unread.ui'
import { failedSetupsKey, failedSetupsStream } from '@/minimalist/lib/workspace-setup.ui'
import { getSessionShareUrl } from '@/utils/sharing-links'

type UiMessage = typeof UiStateMessage.Type

/** What running an item does: first the messages for the `UiProvider`, then the effect. */
export type PaletteRun = {
	readonly ui: ReadonlyArray<UiMessage>
	readonly effect: Effect.Effect<void>
}

/** A lucide icon: its `lucide-react` export name and its data. Draw it with `paletteIcon`. */
export type PaletteIcon = readonly [name: string, node: IconNode]

export type PaletteItem = {
	readonly id: string
	readonly label: string
	readonly detail?: string | undefined
	readonly icon?: PaletteIcon | undefined
	readonly kbd?: string | undefined
	readonly run: PaletteRun
}

/** The icon of an item, as the palette's row draws it (`class="i sm"`). */
export const paletteIcon = <Msg>(h: Html.H<Msg>, icon: PaletteIcon) => Icon(h, icon[0], icon[1], { class: 'i sm' })

/**
 * Runs an item's effect where it outlives the palette, which closes the moment an item is picked: `Effect.runFork` in a
 * Command body. Send `run.ui` to the `UiProvider` with `$.send(UiProvider, message)` in `update`, then run this:
 *   const RunPaletteItem = Command.make('app/minimalist/RunPaletteItem', { args: { run: opaque<PaletteRun>() } },
 *     ({ run }) => runPaletteEffect(run).pipe(Effect.as(Component.noop)))
 */
export const runPaletteEffect = (run: PaletteRun): Effect.Effect<void> =>
	Effect.sync(() => void Effect.runFork(run.effect))

const effectRun = (effect: Effect.Effect<void>): PaletteRun => ({ ui: [], effect })

const uiRun = (...ui: ReadonlyArray<UiMessage>): PaletteRun => ({ ui, effect: Effect.void })

/** The `UiProvider` values the items read (`h.reads.ui` of `reads: { ui: UiProvider }`). */
export type PaletteUi = {
	readonly theme: ThemePreference
	readonly attentionView: boolean
	readonly panelOpen: boolean
}

// -- What the hooks read ---------------------------------------------------------------------------------------------

type SessionReads = {
	readonly canSendPrompt: boolean
	readonly canManageSession: boolean
	readonly hostRow: HostRow | null
	readonly hostOffline: boolean
}

/** What the three result lists are built from. */
export type PaletteRead = {
	/** `useTaskTree().recent`. */
	readonly recent: ReadonlyArray<TaskRow>
	/** `useRecentArtifacts().artifacts`. */
	readonly artifacts: ReadonlyArray<RecentArtifact>
	/** `useOnScreen()`: the task on screen, and the session you're reading in it (the latest when none is picked). */
	readonly task: Task | null
	readonly sessions: ReadonlyArray<Session>
	readonly session: Session | null
	/** `useOpenTaskId()`, which `useUnreadActions()` read. */
	readonly openTaskId: string | undefined
	/** `useSettingsStore((state) => state.defaultEditor)`. */
	readonly editor: EditorType
	/** `useSessionAccess(session)`. */
	readonly canSendPrompt: boolean
	readonly canManageSession: boolean
	/** `useSessionSettings(session)`: the host's row for the model catalog, and whether the host is offline. */
	readonly hostRow: HostRow | null
	readonly hostOffline: boolean
}

type OnScreen = Pick<PaletteRead, 'task' | 'sessions' | 'session' | 'openTaskId'>

type Route = {
	readonly taskId: string | undefined
	readonly sessionId: string | undefined
	readonly searchSession: string | undefined
	readonly searchTask: string | undefined
	readonly pathname: string
}

const stringOrUndefined = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

const sameRoute = (left: Route, right: Route) =>
	left.taskId === right.taskId &&
	left.sessionId === right.sessionId &&
	left.searchSession === right.searchSession &&
	left.searchTask === right.searchTask &&
	left.pathname === right.pathname

const userIdStream = () =>
	browserAuthStream().pipe(
		Stream.map((auth) => auth.user?.id),
		Stream.changes,
	)

// `useTaskTree()`'s `recent`: every task, newest first. The reads are the ones `data.ui` documents.
const recentTasksStream = (): Stream.Stream<ReadonlyArray<TaskRow>> =>
	Stream.zipLatestAll(
		taskTreeTasksStream(false),
		allSessionsStream(),
		projectsStream(),
		archivedProjectsStream(),
		taskTreeTasksStream(false).pipe(
			Stream.map((read) => workspaceTaskIdsKey(read.data ?? [])),
			Stream.changes,
			Stream.switchMap(workspaceProjectsStream),
		),
		allSessionsStream().pipe(
			Stream.map((read) => failedSetupsKey(settingUpTaskIds(read.data ?? []))),
			Stream.changes,
			Stream.switchMap(failedSetupsStream),
		),
		userIdStream(),
	).pipe(
		Stream.map(
			([tasks, sessions, projects, archivedProjects, workspace, setupFailed, userId]) =>
				buildTaskTree({
					tasks: tasks.data ?? [],
					sessions: sessions.data ?? [],
					projects: projects.data,
					archivedProjects: archivedProjects.data?.projects,
					projectByTask: workspace.projectByTask,
					failedWorkspaceTasks: workspace.failedWorkspaceTasks,
					setupFailed,
					userId,
					archived: false,
					scope: 'mine',
					isReady: tasks.isReady && sessions.isReady && !projects.isPending,
				}).recent,
		),
	)

// `useOnScreen()` and `useOpenTaskId()`: the route, then the task, its sessions and the open session for that route.
const onScreenStream = (): Stream.Stream<OnScreen> =>
	Stream.zipLatestAll(
		pathParamStream('taskId'),
		pathParamStream('sessionId'),
		searchParamStream('session'),
		searchParamStream('task'),
		pathnameStream(),
	).pipe(
		Stream.map(
			([taskId, sessionId, searchSession, searchTask, pathname]): Route => ({
				taskId,
				sessionId,
				searchSession: stringOrUndefined(searchSession),
				searchTask: stringOrUndefined(searchTask),
				pathname,
			}),
		),
		Stream.changesWith(sameRoute),
		Stream.switchMap((route) =>
			Stream.zipLatestAll(
				taskRowStream(route.taskId),
				taskSessionsStream(route.taskId),
				sessionStream(route.taskId ? null : (route.sessionId ?? null)),
			).pipe(
				Stream.map(([taskRead, sessionsRead, openSession]): OnScreen => {
					const { task, sessions } = taskOf(taskRead, sessionsRead)
					const picked = route.sessionId ?? route.searchSession
					return {
						task,
						sessions,
						session: sessions.find((entry) => entry.id === picked) ?? sessions.at(-1) ?? null,
						openTaskId: openTaskIdFromRoute(
							{
								taskId: route.taskId,
								sessionId: route.sessionId,
								searchTask: route.searchTask,
								pathname: route.pathname,
							},
							sessionOf(openSession)?.task_id,
						),
					}
				}),
			),
		),
	)

const NO_SESSION_READS: SessionReads = {
	canSendPrompt: false,
	canManageSession: false,
	hostRow: null,
	hostOffline: false,
}

const clockWindow = (session: Session | null) =>
	session ? sharingWindowKeys(session) : { startedAt: null, expiresAt: null }

// `useSessionAccess(session)`: access by the standard UI's rules; a teammate the creator lets prompt waits on the clock.
const accessStream = (session: Session) =>
	Stream.zipLatestAll(
		signedInTaskPermissionsStream(sessionTaskOf(session)),
		multiplayerPromptingEnabledStream(),
	).pipe(
		Stream.switchMap(([{ userId, permissions }, enabled]) =>
			sharingClockStream({
				...clockWindow(isGrantedPrompter(session, userId) ? session : null),
				tick: false,
			}).pipe(
				Stream.map((now) => {
					const access = sessionAccessOf(session, userId, permissions, enabled, now)
					return { canSendPrompt: access.canSendPrompt, canManageSession: access.canManageSession }
				}),
			),
		),
		Stream.changesWith(
			(left, right) =>
				left.canSendPrompt === right.canSendPrompt && left.canManageSession === right.canManageSession,
		),
	)

// `useSessionSettings(session)`'s host: `useHost(session.host_id, session.created_by)`.
const hostStream = (session: Session) =>
	Stream.zipLatestAll(
		hostRowStream(session.host_id, session.created_by),
		hostClockStream(),
		hostClockStream().pipe(
			Stream.map((clock) => clock.resumedAt),
			Stream.changes,
			Stream.switchMap(resumeCheckStream),
		),
		localHostIdStream(),
	).pipe(
		Stream.map(([read, clock, checked, localHostId]) => {
			const host = hostViewOf(read, clock, checked, localHostId)
			return { hostRow: host?.host ?? null, hostOffline: host !== null && !host.online }
		}),
		Stream.changesWith((left, right) => left.hostRow === right.hostRow && left.hostOffline === right.hostOffline),
	)

const sessionStreams = (session: Session | null) =>
	session === null
		? Stream.make(NO_SESSION_READS)
		: Stream.zipLatestWith(accessStream(session), hostStream(session), (access, host) => ({ ...access, ...host }))

// Only what the access and the host depend on restarts them; the rest of the session changing does not.
const sessionKey = (session: Session | null): string | null =>
	session === null
		? null
		: JSON.stringify([
				session.id,
				session.task_id,
				session.resource_owner_user_id,
				session.created_by,
				session.host_id,
				session.multiplayer_prompting_user_ids,
				String(session.multiplayer_prompting_started_at),
				String(session.multiplayer_prompting_expires_at),
			])

/**
 * Everything `useTaskResults`, `useDocumentResults` and `useActionResults` read, as one Stream of `PaletteRead`. Declare it
 * while the palette is open, as the React palette mounted the hooks only then:
 *   Subscription.make('palette', paletteReadStream().pipe(Stream.map((read) => Message.ChangedRead({ read }))))
 * The Model holds the read (`opaque<PaletteRead>()`). Then, in `view`, with the query and the `UiProvider`'s values
 * (`h.reads.ui`):
 *   const tasks = taskResultsOf(read, query)
 *   const documents = documentResultsOf(read, query, ui)
 *   const actions = actionResultsOf(read, query, ui)
 */
export const paletteReadStream = (): Stream.Stream<PaletteRead> =>
	Stream.zipLatestAll(
		recentTasksStream(),
		recentArtifactsStream().pipe(Stream.map((read) => recentArtifactsOf(read).artifacts)),
		onScreenStream(),
		onScreenStream().pipe(
			Stream.map((onScreen) => onScreen.session),
			Stream.changesWith((left, right) => sessionKey(left) === sessionKey(right)),
			Stream.switchMap(sessionStreams),
		),
		zustandStream(useSettingsStore, (state) => state.defaultEditor),
	).pipe(
		Stream.map(
			([recent, artifacts, onScreen, session, editor]): PaletteRead => ({
				recent,
				artifacts,
				...onScreen,
				editor,
				canSendPrompt: session.canSendPrompt,
				canManageSession: session.canManageSession,
				hostRow: session.hostRow,
				hostOffline: session.hostOffline,
			}),
		),
	)

// -- The results -----------------------------------------------------------------------------------------------------

/** Tasks by name, most recent first, numbered for ⌘1–9. Before you type, the six that ⌥⌘1–6 open. */
export const taskResultsOf = (read: Pick<PaletteRead, 'recent'>, query: string): PaletteItem[] => {
	const needle = query.trim().toLowerCase()
	return read.recent
		.filter((row) => !needle || row.task.name.toLowerCase().includes(needle))
		.slice(0, needle ? 9 : 6)
		.map((row, index) => ({
			id: row.task.id,
			label: row.task.name,
			detail: [row.projectName, row.latest ? phaseOf(row.latest) : null].filter(Boolean).join(' · '),
			kbd: `⌘${index + 1}`,
			run: effectRun(navigate({ to: '/tasks/$taskId', params: { taskId: row.task.id } })),
		}))
}

/** Before you type, this task's documents; while searching, any document by its name or its task's. */
export const documentResultsOf = (
	read: Pick<PaletteRead, 'recent' | 'artifacts' | 'task'>,
	query: string,
	ui: Pick<PaletteUi, 'panelOpen'>,
): PaletteItem[] => {
	const { task } = read
	const needle = query.trim().toLowerCase()
	const taskNames = new Map(read.recent.map((row) => [row.task.id, row.task.name]))
	return read.artifacts
		.filter((artifact) => !isPromptArtifact(artifact) && !isAttachment(artifact) && taskNames.has(artifact.task_id))
		.filter((artifact) =>
			needle
				? artifactName(artifact.file_name).toLowerCase().includes(needle) ||
					(taskNames.get(artifact.task_id) ?? '').toLowerCase().includes(needle)
				: artifact.task_id === task?.id,
		)
		.slice(0, needle ? 6 : 4)
		.map((artifact) => {
			const here = artifact.task_id === task?.id
			return {
				id: `artifact-${artifact.id}`,
				label: artifactName(artifact.file_name),
				detail: here
					? `Updated ${formatAgo(toMs(artifact.last_updated_at ?? 0))}`
					: taskNames.get(artifact.task_id),
				icon: ['FileText', FileText] as const,
				run: {
					ui: ui.panelOpen ? [] : [UiStateMessage.ToggledPanel()],
					effect: openInTaskEffect(artifact.task_id, { artifactId: artifact.id }),
				},
			}
		})
}

/** What you can do to the task and session on screen first, then the app-wide actions. */
export const actionResultsOf = (read: PaletteRead, query: string, ui: PaletteUi): PaletteItem[] => {
	const { task, sessions, session } = read
	const taskActions: PaletteItem[] = task
		? [
				{
					id: 'new-session',
					label: 'New session in this task',
					icon: ['ListPlus', ListPlus],
					run: effectRun(navigate({ to: '/', search: { task: task.id } })),
				},
				{
					id: 'archive-task',
					label: 'Archive this task',
					icon: ['Archive', Archive],
					kbd: shortcutHint('archive'),
					run: effectRun(Effect.sync(() => void archiveTarget({ kind: 'task', id: task.id }, true))),
				},
				{
					id: 'mark-unread',
					label: 'Mark as unread',
					icon: ['BellDot', BellDot],
					kbd: shortcutHint('mark-unread'),
					run: effectRun(markUnreadEffect(task.id, sessions.at(-1), read.openTaskId)),
				},
			]
		: []
	return matchActions(
		[...taskActions, ...sessionActionsOf(read), ...appActionsOf(ui)],
		query,
		session ? contextPercent(session) : null,
	)
}

const markUnreadEffect = (taskId: string, latest: Session | undefined, openTaskId: string | undefined) =>
	latest ? markTaskUnreadEffect(taskId, latest.id, openTaskId) : Effect.void

/** Compact, fork, model, permissions and hand-off for whoever may do them; copy and open for anyone. */
export const sessionActionsOf = (read: PaletteRead): PaletteItem[] => {
	const { session, canSendPrompt, canManageSession } = read
	if (!session) {
		return []
	}
	const items: PaletteItem[] = []
	const context = contextPercent(session)
	if (canSendPrompt) {
		items.push(
			{
				id: 'compact',
				label: 'Compact this session',
				detail: context !== null ? `${context}% of context used` : undefined,
				icon: ['Minimize2', Minimize2],
				run: effectRun(
					askAgentEffect({
						sessionId: session.id,
						text: '/compact',
						running: isBusy(session.status),
						toast: {
							sent: 'Compacting the session',
							queued: 'Compact queued. It runs when the agent finishes.',
							failed: 'Could not compact the session. Try again when the agent finishes.',
						},
					}).pipe(Effect.asVoid),
				),
			},
			{
				id: 'fork',
				label: 'Fork from your last message',
				icon: ['GitFork', GitFork],
				kbd: shortcutHint('fork'),
				run: effectRun(Effect.sync(() => requestThread({ kind: 'fork' }))),
			},
		)
	}
	const handoffBlocked = sessionHandoffBlocked(session, canManageSession, read.hostOffline)
	const current = sessionSettings(session)
	const models = canManageSession ? modelCatalog(read.hostRow).models : []
	const autoMode = models.find((model) => model.value === current.model)?.autoMode ?? true
	for (const model of models) {
		if (model.value === current.model) {
			continue
		}
		if (model.agent !== current.agent) {
			if (!handoffBlocked) {
				items.push({
					id: `handoff-${model.value}`,
					label: `Hand off to ${AGENT_NAMES[model.agent]} on ${model.label}`,
					icon: ['ArrowRightLeft', ArrowRightLeft],
					run: effectRun(Effect.sync(() => requestThread({ kind: 'handoff', model: model.value }))),
				})
			}
			continue
		}
		items.push({
			id: `model-${model.value}`,
			label: `Switch model to ${model.label}`,
			icon: ['Cpu', Cpu],
			run: effectRun(changeSessionSettings(session.id, pickModel(current, model), `Model set to ${model.label}`)),
		})
	}
	// Codex always runs without asking, and Auto needs a model that offers it.
	for (const mode of canManageSession && current.agent === 'claude' ? PERMISSION_MODES : []) {
		if (mode.value === current.permissionsMode || (mode.value === 'auto' && !autoMode)) {
			continue
		}
		items.push({
			id: `permissions-${mode.value}`,
			label: `Change permissions to ${mode.label}`,
			icon: ['Shield', Shield],
			run: effectRun(
				changeSessionSettings(
					session.id,
					{ ...current, permissionsMode: mode.value },
					`Permissions set to ${mode.label}`,
				),
			),
		})
	}
	items.push(
		{
			id: 'copy-link',
			label: 'Copy session link',
			icon: ['Link2', Link2],
			run: effectRun(
				Effect.sync(() =>
					copyText(
						getSessionShareUrl(session.id),
						'Session link copied',
						'Could not copy the link. Copy the address from your browser.',
					),
				),
			),
		},
		{
			id: 'copy-dir',
			label: 'Copy working directory',
			icon: ['FolderGit2', FolderGit2],
			run: effectRun(
				Effect.sync(() =>
					copyText(session.working_directory, 'Path copied', 'Could not copy the path. Try again.'),
				),
			),
		},
	)
	if (isElectron() || isTauri()) {
		items.push({
			id: 'open-editor',
			label: 'Open in editor',
			icon: ['SquareArrowOutUpRight', SquareArrowOutUpRight],
			run: effectRun(
				Effect.tryPromise(() =>
					openInEditor({
						path: session.working_directory,
						editor: read.editor === 'system' ? null : read.editor,
					}),
				).pipe(
					Effect.matchEffect({
						onSuccess: () => Effect.void,
						onFailure: () =>
							Effect.sync(
								() =>
									void toast(
										'Could not open the folder in your editor. Check that it is installed and the folder still exists.',
									),
							),
					}),
				),
			),
		})
	}
	return items
}

type GoTo =
	| '/'
	| '/settings/general'
	| '/pull-requests'
	| '/artifacts'
	| '/settings/archived'
	| '/settings/keybindings'
	| '/settings/git'

const go = (to: GoTo) => effectRun(navigate({ to, search: {} }))

/** The app-wide actions: go somewhere, show or hide a panel, pick an appearance. */
export const appActionsOf = (ui: PaletteUi): PaletteItem[] => {
	const themes: PaletteItem[] = [
		{
			id: 'system',
			label: 'Match system appearance',
			icon: ['Monitor', Monitor],
			run: uiRun(UiStateMessage.PickedTheme({ theme: 'system' })),
		},
		{
			id: 'light',
			label: 'Use light appearance',
			icon: ['Sun', Sun],
			run: uiRun(UiStateMessage.PickedTheme({ theme: 'light' })),
		},
		{
			id: 'dark',
			label: 'Use dark appearance',
			icon: ['Moon', Moon],
			run: uiRun(UiStateMessage.PickedTheme({ theme: 'dark' })),
		},
	]
	return [
		{
			id: 'new',
			label: 'New task',
			icon: ['SquarePen', SquarePen],
			kbd: shortcutHint('new-task'),
			run: go('/'),
		},
		{
			id: 'settings',
			label: 'Settings',
			icon: ['Settings', Settings],
			kbd: shortcutHint('settings'),
			run: go('/settings/general'),
		},
		{
			id: 'prs',
			label: 'Go to pull requests',
			icon: ['GitPullRequest', GitPullRequest],
			run: go('/pull-requests'),
		},
		{ id: 'artifacts', label: 'Go to artifacts', icon: ['FileText', FileText], run: go('/artifacts') },
		{
			id: 'attention',
			label: ui.attentionView ? 'Show all tasks' : 'Show what needs you',
			icon: ['Bell', Bell],
			kbd: shortcutHint('attention'),
			run: uiRun(UiStateMessage.ToggledAttentionView()),
		},
		{
			id: 'sidebar',
			label: 'Show or hide the sidebar',
			icon: ['PanelLeft', PanelLeft],
			kbd: shortcutHint('sidebar'),
			run: uiRun(UiStateMessage.ToggledSidebar()),
		},
		{ id: 'archived', label: 'Archived tasks', icon: ['Archive', Archive], run: go('/settings/archived') },
		{
			id: 'shortcuts',
			label: 'Keyboard shortcuts',
			icon: ['Keyboard', Keyboard],
			run: go('/settings/keybindings'),
		},
		{ id: 'git', label: 'Git settings', icon: ['Settings', Settings], run: go('/settings/git') },
		{
			id: 'check-updates',
			label: 'Check for updates',
			icon: ['RefreshCw', RefreshCw],
			run: effectRun(navigate({ to: '/settings/updates', search: { updateCheck: true } })),
		},
		...themes.filter((item) => item.id !== ui.theme),
		{
			id: 'toggle-minimalist',
			label: 'Toggle Minimalist UI',
			icon: ['LayoutTemplate', LayoutTemplate],
			run: effectRun(toggleMinimalistLayout),
		},
	]
}
