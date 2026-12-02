import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Task } from '@humanlayer/db/tables/tasks'
import type { RepositorySourceSelections } from '@humanlayer/schemas/zod/project-workspace'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Data, Effect, Queue, Schema, Stream } from 'effect'
import {
	ChevronDown,
	Folder,
	FolderGit2,
	GitBranch,
	PanelLeft,
	Route,
	Server,
	SkipForward,
	Ticket as TicketIcon,
	X,
} from 'lucide'
import { uuidv7 } from 'uuidv7'

import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { apiQueryStream, readApi } from '@/effect-ui/query.ui'
import { readRouter } from '@/effect-ui/router.ui'
import {
	agentCommandDiscoveryEnabledStream,
	agentSlashCommandRowsStream,
	discoverWorkspaceAgentCommandsStream,
	settleWorkspacePath,
} from '@/hooks/live-queries/use-agent-slash-commands.ui'
import { useDraftsStore } from '@/hooks/stores/draftsStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'
import { missingRepositorySources } from '@/lib/repository-sources'
import { Composer } from '@/minimalist/components/Composer.ui'
import { IssueDialog } from '@/minimalist/components/IssueDialog.ui'
import { DirectoryMenu, HostIcon, HostMenu, TargetMenu } from '@/minimalist/components/LaunchMenus.ui'
import { Menu, MenuItem, MenuSeparator } from '@/minimalist/components/Menu.ui'
import { WiredTaskNavigation } from '@/minimalist/components/WiredTaskNavigation.ui'
import { withAttachments } from '@/minimalist/lib/attachments'
import {
	allSessionsStream,
	archivedProjectsStream,
	buildTaskTree,
	DAEMON_START_COMMAND,
	type HostView,
	hostViewsStream,
	projectsStream,
	recentSourceDirectoriesStream,
	settingUpTaskIds,
	slashCommandsOf,
	taskOf,
	type TaskRow,
	taskRowStream,
	taskSessionsStream,
	taskTreeTasksStream,
	type WorkspaceProjects,
	workspaceProjectsStream,
	workspaceTaskIdsKey,
} from '@/minimalist/lib/data.ui'
import {
	type DirectoryWorktree,
	directoryWorktreeStream,
	editInPlaceStream,
	SetEditInPlace,
} from '@/minimalist/lib/directory-worktree.ui'
import { newTaskDraftKey } from '@/minimalist/lib/drafts'
import { basename } from '@/minimalist/lib/format'
import {
	defaultTarget,
	ensureRepositorySources,
	launchBlocker,
	launchError,
	launchHost,
	launchInTask,
	type LoadedTarget,
	rememberSettings,
	savedSettings,
	startTask,
	type Target,
	targetLabel,
	workingCopy,
} from '@/minimalist/lib/launch'
import { type ComposerSettings, fitSettings, modelCatalog } from '@/minimalist/lib/models'
import {
	setSmallTaskAutoAdvance,
	setTaskSize,
	smallTaskAutoAdvanceNow,
	smallTaskAutoAdvanceStream,
	TASK_SIZES,
	type TaskSize,
	taskSizeNow,
	taskSizeOption,
	taskSizeStream,
	taskSizeWorkflow,
} from '@/minimalist/lib/task-size.ui'
import { githubFullName, type Ticket, ticketLabel } from '@/minimalist/lib/tickets.ui'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'
import type { Attachment } from '@/minimalist/lib/use-attachments.ui'
import {
	AttachmentList,
	attachmentsBlocked,
	attachmentsMetadata,
	attachmentUploadFailedMessage,
	canRetryAttachment,
	markAttachmentUploading,
	PrepareAttachments,
	type PreparedAttachments,
	previewsOf,
	ReleasePreviewsOnLeave,
	removeAttachment,
	RevokePreviews,
	settleAttachment,
	UploadAttachment,
	type UploadResult,
} from '@/minimalist/lib/use-attachments.ui'
import { copyText } from '@/minimalist/lib/use-copy.ui'
import { failedSetupsKey, failedSetupsStream } from '@/minimalist/lib/workspace-setup.ui'
import { getTextFromContent } from '@/utils/tiptap-content'

type HostsRead = { readonly hosts: HostView[]; readonly isReady: boolean }
type TasksRead = Stream.Success<ReturnType<typeof taskTreeTasksStream>>
type SessionsRead = Stream.Success<ReturnType<typeof allSessionsStream>>
type ProjectRows = Stream.Success<ReturnType<typeof projectsStream>>['data']
type ArchivedProjectRows = NonNullable<Stream.Success<ReturnType<typeof archivedProjectsStream>>['data']>['projects']
type TaskRead = Stream.Success<ReturnType<typeof taskRowStream>>
type TaskSessionsRead = Stream.Success<ReturnType<typeof taskSessionsStream>>
type SlashCommandRows = Stream.Success<ReturnType<typeof agentSlashCommandRowsStream>>

/**
 * The directory a new session in a task runs in. On the task's host it is the task's directory.
 * On another host, a project task's workspace is set up again by the server (null here). A
 * directory task uses the directory you chose on that host; without one, it keeps its own
 * directory only when that host has used it recently, and otherwise has none until you choose.
 */
export function resolveSessionDirectory(state: {
	taskDirectory: string | null
	moved: boolean
	directoryTask: boolean
	directories: readonly string[]
	picked: string | null
}): string | null {
	if (!state.moved) return state.taskDirectory
	if (!state.directoryTask) return null
	if (state.picked) return state.picked
	if (!state.taskDirectory) return null
	return state.directories.includes(state.taskDirectory) ? state.taskDirectory : null
}

const NO_FAILED_SETUPS: ReadonlySet<string> = new Set()

const NO_WORKSPACE_PROJECTS: WorkspaceProjects = { projectByTask: new Map(), failedWorkspaceTasks: new Set() }

const NO_DIRECTORIES: ReadonlyArray<string> = []

const NO_FILES: ReadonlyArray<Attachment> = []

// A live read that has not delivered yet: the hook's first render, before its rows arrive.
const pending = <A extends { readonly isReady: boolean }>(read: A): A => ({ ...read, isReady: false })

const IssueProvider = Schema.Literals(['linear', 'github', 'jira'])

const MenuName = Schema.Literals(['target', 'host', 'directory'])

const ExistingWorkspace = Schema.Struct({
	projectId: Schema.UndefinedOr(Schema.String),
	isPending: Schema.Boolean,
	isError: Schema.Boolean,
})

const PickedDirectory = Schema.Struct({ hostId: Schema.String, path: Schema.String })

const Ids = Schema.Struct({ taskId: Schema.String, sessionId: Schema.String, eventId: Schema.String })

const Files = Schema.Array(Schema.instanceOf(File))

export const NewTaskProps = Schema.Struct({
	existingTaskId: Schema.optional(Schema.String),
	projectId: Schema.optional(Schema.String),
	directory: Schema.optional(Schema.String),
	/** A host to start on, such as the one the offline notice offers. */
	hostId: Schema.optional(Schema.String),
})
export type NewTaskProps = typeof NewTaskProps.Type

export const NewTaskMessage = UiSchema.TaggedEnum({
	ChangedHosts: { read: opaque<HostsRead>() },
	ChangedProjects: { projects: opaque<ProjectRows>(), pending: Schema.Boolean },
	ChangedArchivedProjects: { projects: opaque<ArchivedProjectRows | undefined>() },
	ChangedTasks: { read: opaque<TasksRead>() },
	ChangedSessions: { read: opaque<SessionsRead>() },
	ChangedWorkspaceProjects: { projects: opaque<WorkspaceProjects>() },
	ChangedFailedSetups: { failed: opaque<ReadonlySet<string>>() },
	ChangedUserId: { userId: Schema.UndefinedOr(Schema.String) },
	ChangedTask: { read: opaque<TaskRead>() },
	ChangedTaskSessions: { read: opaque<TaskSessionsRead>() },
	ChangedExistingWorkspace: { workspace: ExistingWorkspace },
	ChangedDirectories: { directories: opaque<ReadonlyArray<string>>() },
	ChangedDirectoryWorktree: { worktree: opaque<DirectoryWorktree | null>() },
	ChangedInPlace: { inPlace: Schema.Boolean },
	ChangedDraft: { text: Schema.String },
	StoredDraft: {},
	ChangedTaskSize: { size: opaque<TaskSize>() },
	ChangedSmallAutoAdvance: { autoAdvance: Schema.Boolean },
	ChangedDiscoveryEnabled: { enabled: Schema.Boolean },
	ChangedSlashCommandRows: { read: opaque<SlashCommandRows>() },
	SettledWorkspacePath: { path: Schema.String },
	ChangedSources: { sources: opaque<RepositorySourceSelections | undefined>() },
	RequestedChangeComposer: { value: Schema.String },
	RequestedSubmitComposer: {},
	RequestedSettingsComposer: { settings: opaque<ComposerSettings>() },
	RequestedAddFilesComposer: { files: Files },
	RequestedRetryAttachmentComposer: { entry: opaque<Attachment>() },
	RequestedRemoveAttachmentComposer: { id: Schema.String },
	RequestedAddIssueComposer: { provider: IssueProvider },
	RequestedToastComposer: { text: Schema.String },
	PreparedFiles: { prepared: opaque<PreparedAttachments>() },
	FinishedUpload: { result: opaque<UploadResult>() },
	ClickedTargetButton: {},
	ClickedHostButton: {},
	ClickedDirectoryButton: {},
	ClickedHeroTarget: {},
	ClickedWorkingCopy: { inPlace: Schema.Boolean, directory: Schema.String },
	ClickedRemoveIssue: {},
	ClickedCopyStartCommand: {},
	ClickedTaskSize: {},
	PickedTaskSize: { size: opaque<TaskSize>() },
	ToggledSmallAutoAdvance: {},
	RequestedCloseTaskSizeMenu: {},
	PickedTargetMenu: { target: opaque<Target>() },
	RequestedCloseTargetMenu: {},
	PickedHostMenu: { hostId: Schema.String },
	RequestedCloseHostMenu: {},
	PickedDirectoryMenu: { path: Schema.String },
	RequestedCloseDirectoryMenu: {},
	AttachedIssueDialog: { ticket: opaque<Ticket>() },
	RequestedCloseIssueDialog: {},
	ClickedToggleTaskNavigation: {},
	PressedEscapeNarrowSidebar: {},
	SucceededLaunch: {},
	FailedLaunch: { error: opaque<unknown>() },
})
export type NewTaskMessage = typeof NewTaskMessage.Type

const ids = () => ({ taskId: uuidv7(), sessionId: uuidv7(), eventId: uuidv7() })

// -- Commands ----------------------------------------------------------------------------------------------------------

// A new session in a task, or a new task: what `launch` of the page did once the guards passed.
type LaunchPlan =
	| {
			readonly kind: 'session'
			readonly task: Task
			/** The project whose repositories the new host needs first, when the session moves hosts. */
			readonly ensureSourcesProjectId: string | null
			readonly hostId: string
			readonly sessionId: string
			readonly eventId: string
			readonly text: string
			readonly workingDirectory: string
			readonly settings: ComposerSettings
			readonly draftKey: string
	  }
	| {
			readonly kind: 'task'
			readonly target: LoadedTarget | null
			readonly ids: typeof Ids.Type
			readonly hostId: string
			readonly draft: string
			readonly ticket: Ticket | null
			readonly attachments: ReturnType<typeof attachmentsMetadata>
			readonly settings: ComposerSettings
			readonly taskSize: TaskSize
			readonly smallAutoAdvance: boolean
			readonly draftKey: string
	  }

const runLaunch = async (plan: LaunchPlan): Promise<void> => {
	const api = readApi().client
	const router = readRouter()
	if (plan.kind === 'session') {
		if (plan.ensureSourcesProjectId) {
			await ensureRepositorySources(api, plan.ensureSourcesProjectId, plan.hostId)
		}
		await launchInTask(api, plan.task, {
			sessionId: plan.sessionId,
			eventId: plan.eventId,
			text: plan.text,
			hostId: plan.hostId,
			workingDirectory: plan.workingDirectory,
			settings: plan.settings,
		})
		rememberSettings(plan.settings)
		useDraftsStore.getState().clearDraft(plan.draftKey)
		void router.navigate({
			to: '/tasks/$taskId',
			params: { taskId: plan.task.id },
			search: { session: plan.sessionId },
		})
		return
	}
	if (!plan.target) {
		throw new Error('project not loaded')
	}
	await startTask(api, {
		ids: plan.ids,
		target: plan.target,
		hostId: plan.hostId,
		draft: plan.draft,
		ticket: plan.ticket,
		attachments: plan.attachments,
		settings: plan.settings,
		workflow: taskSizeWorkflow(plan.taskSize, plan.smallAutoAdvance),
		directImplementation: plan.taskSize === 'small',
	})
	rememberSettings(plan.settings)
	useDraftsStore.getState().clearDraft(plan.draftKey)
	void router.navigate({ to: '/tasks/$taskId', params: { taskId: plan.ids.taskId } })
}

class LaunchFailed extends Data.TaggedError('LaunchFailed')<{ readonly cause: unknown }> {}

const LaunchTask = Command.make(
	'app/minimalist/NewTask/LaunchTask',
	{ args: { plan: opaque<LaunchPlan>() } },
	({ plan }) =>
		Effect.tryPromise({ try: () => runLaunch(plan), catch: (cause) => new LaunchFailed({ cause }) }).pipe(
			Effect.match({
				onSuccess: () => NewTaskMessage.SucceededLaunch(),
				onFailure: ({ cause }) => NewTaskMessage.FailedLaunch({ error: cause }),
			}),
		),
)

// `setDraft(next)`: the text goes to the drafts store the other composers use; an empty string removes the draft.
const StoreDraft = Command.make(
	'app/minimalist/NewTask/StoreDraft',
	{ args: { key: Schema.String, text: Schema.String } },
	({ key, text }) =>
		Effect.sync(() => {
			const { setDraft, clearDraft } = useDraftsStore.getState()
			if (text) {
				setDraft(key, text)
			} else {
				clearDraft(key)
			}
			return NewTaskMessage.StoredDraft()
		}),
)

const StoreTaskSize = Command.make(
	'app/minimalist/NewTask/StoreTaskSize',
	{ args: { size: opaque<TaskSize>() } },
	({ size }) => setTaskSize(size).pipe(Effect.as(Component.noop)),
)

const StoreSmallAutoAdvance = Command.make(
	'app/minimalist/NewTask/StoreSmallAutoAdvance',
	{ args: { autoAdvance: Schema.Boolean } },
	({ autoAdvance }) => setSmallTaskAutoAdvance(autoAdvance).pipe(Effect.as(Component.noop)),
)

const CopyStartCommand = Command.make('app/minimalist/NewTask/CopyStartCommand', {}, () =>
	Effect.sync(() =>
		copyText(
			DAEMON_START_COMMAND,
			'Start command copied. Run it in a terminal.',
			`Could not copy the command. Run ${DAEMON_START_COMMAND} in a terminal.`,
		),
	).pipe(Effect.as(Component.noop)),
)

// -- Mounts ------------------------------------------------------------------------------------------------------------

// While the task navigation is open over a narrow window, focus moves into it and Escape closes it; closing it, or
// leaving, puts focus back where it was. The window width is read when the navigation opens, as the effect read it.
const WatchNarrowSidebar = Mount.makeStream(
	'app/minimalist/NewTask/WatchNarrowSidebar',
	{ args: { active: Schema.Boolean } },
	(_node: HTMLElement, args, changes) =>
		Stream.callback<void>(
			Effect.fnUntraced(function* (queue) {
				const state: { release: (() => void) | null } = { release: null }
				const activate = () => {
					if (!matchMedia('(max-width: 1050px)').matches) {
						return () => {}
					}
					const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
					const frame = requestAnimationFrame(() =>
						document.querySelector<HTMLElement>('.task-nav button, .task-nav a')?.focus(),
					)
					const escape = (event: KeyboardEvent) => {
						if (event.key === 'Escape') {
							Queue.offerUnsafe(queue, undefined)
						}
					}
					window.addEventListener('keydown', escape)
					return () => {
						cancelAnimationFrame(frame)
						window.removeEventListener('keydown', escape)
						opener?.focus()
					}
				}
				const sync = (active: boolean) => {
					if (active && state.release === null) {
						state.release = activate()
					} else if (!active && state.release !== null) {
						state.release()
						state.release = null
					}
				}
				yield* Effect.acquireRelease(
					Effect.sync(() => sync(args.active)),
					() => Effect.sync(() => sync(false)),
				)
				yield* Stream.runForEach(changes, (next) => Effect.sync(() => sync(next.active))).pipe(
					Effect.forkScoped,
				)
			}),
		),
)

// -- What the page derives ---------------------------------------------------------------------------------------------

type NewTaskModel = {
	readonly hosts: HostsRead
	readonly projects: ProjectRows
	readonly projectsPending: boolean
	readonly taskRead: TaskRead
	readonly taskSessionsRead: TaskSessionsRead
	readonly existingWorkspace: typeof ExistingWorkspace.Type
	readonly directories: ReadonlyArray<string>
	readonly directoryWorktree: DirectoryWorktree | null
	readonly inPlace: boolean
	readonly hostId: string | null
	readonly pickedDirectory: typeof PickedDirectory.Type | null
	readonly target: Target | null
	readonly latest: TaskRow | undefined
	readonly picked: ComposerSettings
	readonly discoveryEnabled: boolean
	readonly slashRows: SlashCommandRows | undefined
	readonly sources: RepositorySourceSelections | undefined
}

// The page of the React `NewTask`, from what it read: every value its render computed on the way to its markup.
const derive = (props: NewTaskProps, model: NewTaskModel) => {
	const { existingTaskId, projectId, directory } = props
	const { hosts, isReady: hostsReady } = model.hosts
	const existing = taskOf(model.taskRead, model.taskSessionsRead)
	const latestExisting = existing.sessions.at(-1) ?? null
	const existingWorkspace = model.existingWorkspace
	const existingProjectId = existing.task?.workspace_id ? existingWorkspace.projectId : existing.task?.project_id
	const taskHost = hosts.find((entry) => entry.host.host_id === latestExisting?.host_id) ?? null
	const host = launchHost(hosts, {
		picked: model.hostId,
		task: existingTaskId && latestExisting?.host_id ? { hostId: latestExisting.host_id } : null,
	})
	const taskDirectory = latestExisting?.working_directory ?? existing.task?.default_working_directory ?? null
	const moved = Boolean(
		existingTaskId && host && latestExisting?.host_id && host.host.host_id !== latestExisting.host_id,
	)
	const directoryTask = Boolean(existingTaskId && existing.task && !existing.task.workspace_id)
	// A directory chosen for a moved directory task belongs to the host it was chosen on.
	const { pickedDirectory } = model
	const sessionDirectory = resolveSessionDirectory({
		taskDirectory,
		moved,
		directoryTask,
		directories: model.directories,
		picked: pickedDirectory && pickedDirectory.hostId === host?.host.host_id ? pickedDirectory.path : null,
	})
	const catalog = modelCatalog(host?.host)
	const settings = fitSettings(model.picked, catalog)
	const requestedProject = projectId ? model.projects?.find((project) => project.id === projectId) : undefined
	let requested: Target | null = null
	if (requestedProject) {
		requested = { kind: 'project', projectId: requestedProject.id, name: requestedProject.name }
	} else if (directory) {
		requested = { kind: 'directory', path: directory }
	}
	// A project named in the address is where the task goes, so wait for it rather than guess another.
	const awaitingProject = Boolean(projectId) && model.projectsPending
	const effectiveTarget =
		model.target ??
		requested ??
		(awaitingProject
			? null
			: defaultTarget({ latest: model.latest, directory: model.directories[0], project: model.projects?.[0] }))
	const targetProject =
		effectiveTarget?.kind === 'project'
			? model.projects?.find((project) => project.id === effectiveTarget.projectId)
			: undefined
	const targetDirectory = !existingTaskId && effectiveTarget?.kind === 'directory' ? effectiveTarget.path : null
	const directoryWorktree = model.directoryWorktree
	// A directory that can get worktrees gets them, unless you chose to edit it in place.
	const worktreePlan = directoryWorktree?.kind === 'available' && !model.inPlace ? directoryWorktree : null
	let workspace: LoadedTarget | null = null
	if (effectiveTarget?.kind === 'directory') {
		workspace = { ...effectiveTarget, worktree: worktreePlan?.plan ?? null }
	} else if (targetProject) {
		workspace = { kind: 'project', project: targetProject }
	}
	let composerDirectory: string | null = null
	if (existingTaskId) {
		composerDirectory = sessionDirectory
	} else if (effectiveTarget?.kind === 'directory') {
		composerDirectory = effectiveTarget.path
	}
	let sourceProjectId = ''
	if (existingTaskId) {
		sourceProjectId = existingProjectId ?? ''
	} else if (effectiveTarget?.kind === 'project') {
		sourceProjectId = effectiveTarget.projectId
	}
	const sourceHostId = host?.host.host_id ?? ''
	// A project repository with no checkout on this host is cloned by the host on first launch.
	let copyIsProject = effectiveTarget?.kind === 'project'
	if (existingTaskId) {
		copyIsProject = Boolean(existing.task?.workspace_id)
	}
	const copy = workingCopy({
		inTask: Boolean(existingTaskId),
		project: copyIsProject,
		clonesFirst: missingRepositorySources(model.sources).length > 0,
		hostName: host?.name ?? 'The host',
		movedFrom: host && taskHost && host !== taskHost ? taskHost.name : null,
		directoryWorktrees: worktreePlan,
	})
	const copyTitle =
		directoryWorktree?.kind === 'unavailable' && directoryWorktree.reason
			? `${copy?.title}. ${directoryWorktree.reason}`
			: copy?.title
	const targetName = existingTaskId ? (existing.task?.name ?? null) : targetLabel(effectiveTarget)
	let blocker = launchBlocker({ host, needsTarget: !existingTaskId, target: effectiveTarget })
	if (!hostsReady || awaitingProject) {
		blocker = 'Loading…'
	} else if (!existingTaskId && effectiveTarget?.kind === 'directory' && !directoryWorktree) {
		blocker = 'Reading workspace.json…'
	} else if (existingTaskId && !existing.isReady) {
		blocker = 'Loading task…'
	} else if (existingTaskId && !existing.task) {
		blocker = "This task doesn't exist"
	} else if (existingTaskId && existing.task?.workspace_id && existingWorkspace.isPending) {
		blocker = 'Loading workspace…'
	} else if (existingTaskId && existing.task?.workspace_id && existingWorkspace.isError) {
		blocker = 'Could not load workspace. Refresh this task and try again.'
	} else if (
		existingTaskId &&
		!existing.task?.workspace_id &&
		!latestExisting?.working_directory &&
		!existing.task?.default_working_directory
	) {
		blocker = 'Choose a task with a workspace or directory'
	} else if (host && moved && directoryTask && !sessionDirectory) {
		blocker = `Choose a directory on ${host.name}`
	}
	return {
		existing,
		latestExisting,
		existingProjectId,
		hosts,
		hostsReady,
		host,
		moved,
		directoryTask,
		taskDirectory,
		sessionDirectory,
		catalog,
		settings,
		effectiveTarget,
		targetProject,
		targetDirectory,
		directoryWorktree,
		workspace,
		composerDirectory,
		sourceProjectId,
		sourceHostId,
		copy,
		copyTitle,
		targetName,
		blocker,
	}
}

// `useTaskTree()`'s latest task, from the reads it was built of.
const latestOf = (tree: {
	readonly tasks: TasksRead
	readonly sessions: SessionsRead
	readonly projects: ProjectRows
	readonly archivedProjects: ArchivedProjectRows | undefined
	readonly workspaceProjects: WorkspaceProjects
	readonly failedSetups: ReadonlySet<string>
	readonly userId: string | undefined
}): TaskRow | undefined =>
	buildTaskTree({
		tasks: tree.tasks.data ?? [],
		sessions: tree.sessions.data ?? [],
		projects: tree.projects,
		archivedProjects: tree.archivedProjects,
		projectByTask: tree.workspaceProjects.projectByTask,
		failedWorkspaceTasks: tree.workspaceProjects.failedWorkspaceTasks,
		setupFailed: tree.failedSetups,
		userId: tree.userId,
		archived: false,
		scope: 'mine',
		isReady: true,
	}).recent[0]

// -- Views -------------------------------------------------------------------------------------------------------------

/** The greeting over the composer, naming the selected project or directory. */
const Hero = (h: Html.H<NewTaskMessage>, input: { readonly name: string | null }) =>
	h.div
		.class('hero')
		.children(
			h.h1.children(
				input.name
					? [
							'What should we work on in',
							' ',
							h.u.children(
								h.button
									.attr('type', 'button')
									.on('click', NewTaskMessage.ClickedHeroTarget())
									.children(input.name),
							),
							'?',
						]
					: 'What should we work on?',
			),
		)

/** The issue a new task starts from, linked, with a button to drop it. */
const IssueChip = (h: Html.H<NewTaskMessage>, input: { readonly ticket: Ticket }) => {
	const { ticket } = input
	return h.span
		.class('issue-chip')
		.attr('title', ticket.name)
		.children(
			Icon(h, 'Ticket', TicketIcon, { class: 'i sm', strokeWidth: 1.6 }),
			ticket.url
				? h.a
						.attrs({ href: ticket.url, target: '_blank', rel: 'noreferrer' })
						.class('ell')
						.children(ticket.name)
				: h.span.class('ell').children(ticket.name),
			h.button
				.attrs({ type: 'button', 'aria-label': `Remove ${ticketLabel(ticket)}` })
				.on('click', NewTaskMessage.ClickedRemoveIssue())
				.children(Icon(h, 'X', X, { class: 'i sm' })),
		)
}

/** Nothing can launch until a daemon runs somewhere; the same card the thread shows for an offline host. */
const NoHostsNotice = (h: Html.H<NewTaskMessage>) =>
	h.div
		.attr('role', 'status')
		.class('notice')
		.children(
			Icon(h, 'Server', Server, { class: 'i sm', strokeWidth: 1.6 }),
			h.div
				.class('body')
				.children(
					h.b.children('No hosts online'),
					h.div.class('d').children('Start a daemon where your code lives to launch tasks.'),
					h.div
						.class('acts')
						.children(
							h.button
								.attrs({ type: 'button', title: DAEMON_START_COMMAND })
								.class('btn')
								.on('click', NewTaskMessage.ClickedCopyStartCommand())
								.children('Copy start command'),
						),
				),
		)

const WorkingCopyIcon = (h: Html.H<NewTaskMessage>, input: { readonly branch: boolean }) =>
	input.branch
		? Icon(h, 'GitBranch', GitBranch, { class: 'i sm', strokeWidth: 1.6 })
		: Icon(h, 'Folder', Folder, { class: 'i sm', strokeWidth: 1.6 })

/**
 * How big the new task is, which picks its workflow; small tasks also choose whether the pull request follows on its
 * own. Both picks stick on this device. The button and its menu, as the children to spread into the strip.
 */
const taskSizePicker = (
	h: Html.H<NewTaskMessage>,
	input: {
		readonly anchorId: string
		readonly size: TaskSize
		readonly autoAdvance: boolean
		readonly open: boolean
	},
) => {
	const { size, autoAdvance } = input
	const current = taskSizeOption(size)
	const autoPr = size === 'small' && autoAdvance
	const autoAdvanceItems =
		size === 'small'
			? [
					MenuSeparator(h).key('size-separator'),
					MenuItem(h, {
						icon: Icon(h, 'SkipForward', SkipForward, { class: 'i sm', strokeWidth: 1.6 }).attr(
							'fill',
							'currentColor',
						),
						label: 'Auto-advance to pull request',
						detail: 'Describe the pull request when implementation is done',
						checked: autoAdvance,
						onSelect: NewTaskMessage.ToggledSmallAutoAdvance(),
					}).key('auto-advance'),
				]
			: []
	return [
		h.button
			.key('task-size')
			.attrs({
				id: input.anchorId,
				type: 'button',
				'aria-label': `Task size: ${current.label}${autoPr ? ', auto-advance to pull request' : ''}`,
				title: autoPr ? `${current.description}\nAuto-advances to the pull request` : current.description,
			})
			.class('task-size')
			.on('click', NewTaskMessage.ClickedTaskSize())
			.children(
				Icon(h, 'Route', Route, { class: 'i sm', strokeWidth: 1.6 }),
				current.label,
				autoPr
					? Icon(h, 'SkipForward', SkipForward, { class: 'i sm task-size-auto', strokeWidth: 1.6 }).attr(
							'fill',
							'currentColor',
						)
					: null,
				Icon(h, 'ChevronDown', ChevronDown, { class: 'i sm' }),
			),
		Menu(h, {
			key: 'task-size-menu',
			props: { anchorId: input.anchorId, open: input.open, placement: 'above-end', width: 300 },
			onEmit: { RequestedClose: () => NewTaskMessage.RequestedCloseTaskSizeMenu() },
			slots: {
				body: [
					...TASK_SIZES.map((option) =>
						MenuItem(h, {
							label: option.label,
							detail: option.description,
							checked: option.value === size,
							onSelect: NewTaskMessage.PickedTaskSize({ size: option.value }),
						}).key(option.value),
					),
					...autoAdvanceItems,
				],
			},
		}),
	]
}

// -- The page ----------------------------------------------------------------------------------------------------------

/**
 * The new-task page: pick where and on which host, write the prompt, launch. With an `existingTaskId` it starts a new
 * session in that task, beside the task's navigation. Draw it under a `UiProvider` (the task navigation reads it, and
 * the toasts and the sidebar go through it), and inside the task's diff scope when it has one:
 *   NewTask(h, { props: { existingTaskId?, projectId?, directory?, hostId? } })
 */
export const NewTask = Html.component({
	name: 'MinimalistNewTask',
	props: NewTaskProps,
	model: Schema.Struct({
		hosts: opaque<HostsRead>(),
		projects: opaque<ProjectRows>(),
		projectsPending: Schema.Boolean,
		archivedProjects: opaque<ArchivedProjectRows | undefined>(),
		tasks: opaque<TasksRead>(),
		sessions: opaque<SessionsRead>(),
		workspaceProjects: opaque<WorkspaceProjects>(),
		failedSetups: opaque<ReadonlySet<string>>(),
		userId: Schema.UndefinedOr(Schema.String),
		// `useTaskTree().recent[0]`, rebuilt whenever one of the reads above changes.
		latest: opaque<TaskRow | undefined>(),
		taskRead: opaque<TaskRead>(),
		taskSessionsRead: opaque<TaskSessionsRead>(),
		existingWorkspace: ExistingWorkspace,
		directories: opaque<ReadonlyArray<string>>(),
		directoryWorktree: opaque<DirectoryWorktree | null>(),
		inPlace: Schema.Boolean,
		hostId: Schema.NullOr(Schema.String),
		pickedDirectory: Schema.NullOr(PickedDirectory),
		target: Schema.NullOr(opaque<Target>()),
		draft: Schema.String,
		// Draft writes in flight: the store echoes each one back, and an echo of an older text must not replace newer typing.
		pendingDraftWrites: Schema.Number,
		ticket: Schema.NullOr(opaque<Ticket>()),
		issueDialog: Schema.NullOr(IssueProvider),
		launching: Schema.Boolean,
		ids: Ids,
		files: AttachmentList,
		picked: opaque<ComposerSettings>(),
		menu: Schema.NullOr(MenuName),
		sizeMenuOpen: Schema.Boolean,
		taskSize: opaque<TaskSize>(),
		smallAutoAdvance: Schema.Boolean,
		discoveryEnabled: Schema.Boolean,
		slashRows: opaque<SlashCommandRows | undefined>(),
		settledWorkspacePath: Schema.String,
		sources: opaque<RepositorySourceSelections | undefined>(),
	}),
	message: NewTaskMessage,
	restore: false,
	reads: { ui: UiProvider },
}).make({
	init: ({ props }) => ({
		hosts: { hosts: [], isReady: false },
		projects: undefined,
		projectsPending: true,
		archivedProjects: undefined,
		tasks: pending(noLiveQueryRead()),
		sessions: pending(noLiveQueryRead()),
		workspaceProjects: NO_WORKSPACE_PROJECTS,
		failedSetups: NO_FAILED_SETUPS,
		userId: undefined,
		latest: undefined,
		taskRead: props.existingTaskId ? pending(noLiveQueryRead()) : noLiveQueryRead(),
		taskSessionsRead: props.existingTaskId ? pending(noLiveQueryRead()) : noLiveQueryRead(),
		existingWorkspace: { projectId: undefined, isPending: true, isError: false },
		directories: NO_DIRECTORIES,
		directoryWorktree: null,
		inPlace: false,
		hostId: props.hostId ?? null,
		pickedDirectory: null,
		target: null,
		draft: getTextFromContent(useDraftsStore.getState().drafts[newTaskDraftKey(props.existingTaskId)] ?? null),
		pendingDraftWrites: 0,
		ticket: null,
		issueDialog: null,
		launching: false,
		ids: ids(),
		files: NO_FILES,
		picked: savedSettings(),
		menu: null,
		sizeMenuOpen: false,
		taskSize: taskSizeNow(),
		smallAutoAdvance: smallTaskAutoAdvanceNow(),
		discoveryEnabled: useSettingsStore.getState().agentCommandDiscoveryEnabled,
		slashRows: undefined,
		settledWorkspacePath: props.existingTaskId ? '' : (props.directory?.trim() ?? ''),
		sources: undefined,
	}),
	update: ($, message) => {
		const { props, model } = $
		const draftKey = newTaskDraftKey(props.existingTaskId)
		const upload = (entry: Attachment) =>
			UploadAttachment.make({
				id: entry.id,
				file: entry.file,
				taskId: props.existingTaskId ?? model.ids.taskId,
				existing: Boolean(props.existingTaskId),
			}).pipe(Command.map((result) => NewTaskMessage.FinishedUpload({ result })))
		const treeChange = (patch: Partial<Parameters<typeof latestOf>[0]>) => {
			const next = { ...model, ...patch }
			return { ...patch, latest: props.existingTaskId ? undefined : latestOf(next) }
		}
		return NewTaskMessage.match(message, {
			ChangedHosts: ({ read }) => $.evolve({ hosts: read }),
			ChangedProjects: ({ projects, pending: projectsPending }) => {
				const patch = treeChange({ projects })
				return $.evolve({ ...patch, projectsPending })
			},
			ChangedArchivedProjects: ({ projects }) => $.evolve(treeChange({ archivedProjects: projects })),
			ChangedTasks: ({ read }) => $.evolve(treeChange({ tasks: read })),
			ChangedSessions: ({ read }) => $.evolve(treeChange({ sessions: read })),
			ChangedWorkspaceProjects: ({ projects }) => $.evolve(treeChange({ workspaceProjects: projects })),
			ChangedFailedSetups: ({ failed }) => $.evolve(treeChange({ failedSetups: failed })),
			ChangedUserId: ({ userId }) => $.evolve(treeChange({ userId })),
			ChangedTask: ({ read }) => $.evolve({ taskRead: read }),
			ChangedTaskSessions: ({ read }) => $.evolve({ taskSessionsRead: read }),
			ChangedExistingWorkspace: ({ workspace }) => $.evolve({ existingWorkspace: workspace }),
			ChangedDirectories: ({ directories }) => $.evolve({ directories }),
			ChangedDirectoryWorktree: ({ worktree }) => $.evolve({ directoryWorktree: worktree }),
			ChangedInPlace: ({ inPlace }) => $.evolve({ inPlace }),
			ChangedDraft: ({ text }) => (model.pendingDraftWrites > 0 ? $.evolve({}) : $.evolve({ draft: text })),
			StoredDraft: () => $.evolve({ pendingDraftWrites: (count) => Math.max(0, count - 1) }),
			ChangedTaskSize: ({ size }) => $.evolve({ taskSize: size }),
			ChangedSmallAutoAdvance: ({ autoAdvance }) => $.evolve({ smallAutoAdvance: autoAdvance }),
			ChangedDiscoveryEnabled: ({ enabled }) => $.evolve({ discoveryEnabled: enabled }),
			ChangedSlashCommandRows: ({ read }) => $.evolve({ slashRows: read }),
			SettledWorkspacePath: ({ path }) => {
				const current = derive(props, model).composerDirectory?.trim() ?? ''
				return path === current ? $.evolve({ settledWorkspacePath: path }) : $.evolve({})
			},
			ChangedSources: ({ sources }) => $.evolve({ sources }),
			RequestedChangeComposer: ({ value }) =>
				$.evolve({ draft: value, pendingDraftWrites: (count) => count + 1 }).run(
					StoreDraft.make({ key: draftKey, text: value }),
				),
			RequestedSubmitComposer: () => {
				const derived = derive(props, model)
				const { host, blocker, existing, latestExisting, settings } = derived
				if (
					(!model.draft.trim() && attachmentsMetadata(model.files).length === 0 && !model.ticket) ||
					!host ||
					blocker ||
					model.launching ||
					attachmentsBlocked(model.files)
				) {
					return $.evolve({})
				}
				const hostId = host.host.host_id
				if (props.existingTaskId && existing.task) {
					const plan: LaunchPlan = {
						kind: 'session',
						task: existing.task,
						ensureSourcesProjectId:
							derived.existingProjectId && hostId !== latestExisting?.host_id
								? derived.existingProjectId
								: null,
						hostId,
						sessionId: model.ids.sessionId,
						eventId: model.ids.eventId,
						text: withAttachments(model.draft, existing.task.slug ?? '', attachmentsMetadata(model.files)),
						workingDirectory: derived.sessionDirectory ?? derived.taskDirectory ?? '',
						settings,
						draftKey,
					}
					return $.evolve({ launching: true }).run(LaunchTask.make({ plan }))
				}
				const plan: LaunchPlan = {
					kind: 'task',
					target: derived.workspace,
					ids: model.ids,
					hostId,
					draft: model.draft,
					ticket: model.ticket,
					attachments: attachmentsMetadata(model.files),
					settings,
					taskSize: model.taskSize,
					smallAutoAdvance: model.smallAutoAdvance,
					draftKey,
				}
				return $.evolve({ launching: true }).run(LaunchTask.make({ plan }))
			},
			RequestedSettingsComposer: ({ settings }) => $.evolve({ picked: settings }),
			RequestedAddFilesComposer: ({ files }) =>
				$.run(
					PrepareAttachments.make({ files: [...files], count: model.files.length }).pipe(
						Command.map((prepared) => NewTaskMessage.PreparedFiles({ prepared })),
					),
				),
			RequestedRetryAttachmentComposer: ({ entry }) =>
				canRetryAttachment(entry)
					? $.evolve({ files: (files) => markAttachmentUploading(files, entry.id) }).run(upload(entry))
					: $.evolve({}),
			RequestedRemoveAttachmentComposer: ({ id }) => {
				const removed = model.files.find((file) => file.id === id)
				const step = $.evolve({ files: (files) => removeAttachment(files, id) }).run(
					Command.interrupt(UploadAttachment, { id }),
				)
				return removed ? step.run(RevokePreviews.make({ urls: previewsOf([removed]) })) : step
			},
			RequestedAddIssueComposer: ({ provider }) => $.evolve({ issueDialog: provider }),
			RequestedToastComposer: ({ text }) => $.send(UiProvider, UiStateMessage.ShowedToast({ text })),
			PreparedFiles: ({ prepared }) => {
				const added = $.evolve({ files: (files) => [...files, ...prepared.entries] })
				const step = prepared.entries.length > 0 ? added.run(...prepared.entries.map(upload)) : added
				// One toast shows at a time, so only the last text of the batch is ever seen.
				const text = prepared.toasts.at(-1)
				return text === undefined ? step : step.send(UiProvider, UiStateMessage.ShowedToast({ text }))
			},
			FinishedUpload: ({ result }) => {
				const name = model.files.find((file) => file.id === result.id)?.file.name
				const step = $.evolve({ files: (files) => settleAttachment(files, result) })
				return result.status === 'failed' && name !== undefined
					? step.send(UiProvider, UiStateMessage.ShowedToast({ text: attachmentUploadFailedMessage(name) }))
					: step
			},
			ClickedTargetButton: () => $.evolve({ menu: 'target' }),
			ClickedHostButton: () => $.evolve({ menu: 'host' }),
			ClickedDirectoryButton: () => $.evolve({ menu: 'directory' }),
			ClickedHeroTarget: () => $.evolve({ menu: 'target' }),
			ClickedWorkingCopy: ({ inPlace, directory }) =>
				$.run(SetEditInPlace.make({ directory, inPlace: !inPlace })),
			ClickedRemoveIssue: () => $.evolve({ ticket: null }),
			ClickedCopyStartCommand: () => $.run(CopyStartCommand.make({})),
			ClickedTaskSize: () => $.evolve({ sizeMenuOpen: true }),
			PickedTaskSize: ({ size }) =>
				$.evolve({ taskSize: size, sizeMenuOpen: false }).run(StoreTaskSize.make({ size })),
			ToggledSmallAutoAdvance: () =>
				$.evolve({ smallAutoAdvance: (autoAdvance) => !autoAdvance }).run(
					StoreSmallAutoAdvance.make({ autoAdvance: !model.smallAutoAdvance }),
				),
			RequestedCloseTaskSizeMenu: () => $.evolve({ sizeMenuOpen: false }),
			PickedTargetMenu: ({ target }) => $.evolve({ target }),
			RequestedCloseTargetMenu: () => $.evolve({ menu: null }),
			// A picked directory stays picked. Dropping it fell back to the default target, often a project, and launched a
			// worktree of the wrong repository instead of running in place. A directory chosen for a session in a task is
			// only good on its host, so it goes.
			PickedHostMenu: ({ hostId }) =>
				$.evolve({
					hostId,
					pickedDirectory: (picked) => (hostId !== derive(props, model).host?.host.host_id ? null : picked),
				}),
			RequestedCloseHostMenu: () => $.evolve({ menu: null }),
			PickedDirectoryMenu: ({ path }) => {
				const host = derive(props, model).host
				return host ? $.evolve({ pickedDirectory: { hostId: host.host.host_id, path } }) : $.evolve({})
			},
			RequestedCloseDirectoryMenu: () => $.evolve({ menu: null }),
			AttachedIssueDialog: ({ ticket }) => $.evolve({ ticket }),
			RequestedCloseIssueDialog: () => $.evolve({ issueDialog: null }),
			ClickedToggleTaskNavigation: () => $.send(UiProvider, UiStateMessage.ToggledTaskSidebar()),
			PressedEscapeNarrowSidebar: () => $.send(UiProvider, UiStateMessage.ToggledTaskSidebar()),
			SucceededLaunch: () => $.evolve({ launching: false }),
			FailedLaunch: ({ error }) =>
				$.evolve({ launching: false }).send(
					UiProvider,
					UiStateMessage.ShowedToast({ text: launchError(error) }),
				),
		})
	},
	subscriptions: ({ props, model }) => {
		const { existingTaskId } = props
		const derived = derive(props, model)
		const { host, settings } = derived
		const hostId = host?.host.host_id ?? null
		const draftKey = newTaskDraftKey(existingTaskId)
		const workspaceId = derived.existing.task?.workspace_id
		const reported =
			model.slashRows?.data?.some((row) => row.workspace_path === model.settledWorkspacePath) ?? false
		return [
			Subscription.make(
				'hosts',
				hostViewsStream().pipe(Stream.map((read) => NewTaskMessage.ChangedHosts({ read }))),
			),
			Subscription.make(
				'projects',
				projectsStream().pipe(
					Stream.map((query) =>
						NewTaskMessage.ChangedProjects({ projects: query.data, pending: query.isPending }),
					),
				),
			),
			Subscription.make(
				'user',
				browserAuthStream().pipe(
					Stream.map((auth) => auth.user?.id),
					Stream.changes,
					Stream.map((userId) => NewTaskMessage.ChangedUserId({ userId })),
				),
			),
			// The task tree only picks the target a new task starts on, so a new session in a task skips it.
			!existingTaskId &&
				Subscription.make(
					'tasks',
					taskTreeTasksStream(false).pipe(Stream.map((read) => NewTaskMessage.ChangedTasks({ read }))),
				),
			!existingTaskId &&
				Subscription.make(
					'sessions',
					allSessionsStream().pipe(Stream.map((read) => NewTaskMessage.ChangedSessions({ read }))),
				),
			!existingTaskId &&
				Subscription.make(
					'archived-projects',
					archivedProjectsStream().pipe(
						Stream.map((query) =>
							NewTaskMessage.ChangedArchivedProjects({ projects: query.data?.projects }),
						),
					),
				),
			!existingTaskId &&
				Subscription.make('workspace-projects', [workspaceTaskIdsKey(model.tasks.data ?? [])], ([key]) =>
					workspaceProjectsStream(key).pipe(
						Stream.map((projects) => NewTaskMessage.ChangedWorkspaceProjects({ projects })),
					),
				),
			!existingTaskId &&
				Subscription.make(
					'failed-setups',
					[failedSetupsKey(settingUpTaskIds(model.sessions.data ?? []))],
					([key]) =>
						failedSetupsStream(key).pipe(
							Stream.map((failed) => NewTaskMessage.ChangedFailedSetups({ failed })),
						),
				),
			Subscription.make('task', [existingTaskId ?? null], ([taskId]) =>
				taskRowStream(taskId).pipe(Stream.map((read) => NewTaskMessage.ChangedTask({ read }))),
			),
			Subscription.make('task-sessions', [existingTaskId ?? null], ([taskId]) =>
				taskSessionsStream(taskId).pipe(Stream.map((read) => NewTaskMessage.ChangedTaskSessions({ read }))),
			),
			Subscription.make(
				'existing-workspace',
				[existingTaskId ?? '', Boolean(existingTaskId && workspaceId)],
				([taskId, enabled]) =>
					apiQueryStream(({ queryClient: api }) => ({
						...api.projectWorkspaces.getStatus.queryOptions({
							input: { taskId },
							context: { silent: true },
						}),
						enabled,
					})).pipe(
						Stream.map((query) =>
							NewTaskMessage.ChangedExistingWorkspace({
								workspace: {
									projectId: query.data?.workspace.projectId,
									isPending: query.isPending,
									isError: query.isError,
								},
							}),
						),
					),
			),
			Subscription.make('directories', [hostId, model.userId ?? null], ([selectedHostId, userId]) =>
				recentSourceDirectoriesStream(selectedHostId, userId).pipe(
					Stream.map((directories) => NewTaskMessage.ChangedDirectories({ directories })),
				),
			),
			Subscription.make('directory-worktree', [derived.targetDirectory, hostId], ([directory, selectedHostId]) =>
				directoryWorktreeStream(directory, selectedHostId).pipe(
					Stream.map((worktree) => NewTaskMessage.ChangedDirectoryWorktree({ worktree })),
				),
			),
			Subscription.make('edit-in-place', [derived.targetDirectory], ([directory]) =>
				editInPlaceStream(directory).pipe(Stream.map((inPlace) => NewTaskMessage.ChangedInPlace({ inPlace }))),
			),
			Subscription.make('draft', [draftKey], ([key]) =>
				zustandStream(useDraftsStore, (state) => state.drafts[key] ?? null).pipe(
					Stream.map((content) => NewTaskMessage.ChangedDraft({ text: getTextFromContent(content) })),
				),
			),
			Subscription.make(
				'task-size',
				taskSizeStream().pipe(Stream.map((size) => NewTaskMessage.ChangedTaskSize({ size }))),
			),
			Subscription.make(
				'small-auto-advance',
				smallTaskAutoAdvanceStream().pipe(
					Stream.map((autoAdvance) => NewTaskMessage.ChangedSmallAutoAdvance({ autoAdvance })),
				),
			),
			Subscription.make(
				'agent-command-discovery',
				agentCommandDiscoveryEnabledStream().pipe(
					Stream.map((enabled) => NewTaskMessage.ChangedDiscoveryEnabled({ enabled })),
				),
			),
			Subscription.make(
				'slash-command-rows',
				[hostId, settings.agent, model.discoveryEnabled],
				([selectedHostId, agent, discoveryEnabled]) =>
					agentSlashCommandRowsStream({ hostId: selectedHostId, agent, discoveryEnabled }).pipe(
						Stream.map((read) => NewTaskMessage.ChangedSlashCommandRows({ read })),
					),
			),
			// `useDebounce(workspacePath.trim(), 500)`: a change restarts the wait.
			Subscription.make('settle-workspace-path', [derived.composerDirectory?.trim() ?? ''], ([path]) =>
				Stream.fromEffect(
					settleWorkspacePath(path).pipe(
						Effect.map((settled) => NewTaskMessage.SettledWorkspacePath({ path: settled })),
					),
				),
			),
			Subscription.make(
				'discover-workspace-agent-commands',
				[
					hostId,
					settings.agent,
					model.settledWorkspacePath,
					model.discoveryEnabled && (model.slashRows?.isReady ?? false),
					reported,
				],
				([selectedHostId, agent, settledWorkspacePath, enabled, alreadyReported]) =>
					discoverWorkspaceAgentCommandsStream({
						hostId: selectedHostId,
						agent,
						settledWorkspacePath,
						enabled,
						alreadyReported,
					}),
			),
			Subscription.make(
				'repository-sources',
				[derived.sourceProjectId, derived.sourceHostId],
				([projectId, sourceHostId]) =>
					apiQueryStream(({ queryClient: api }) => ({
						...api.projects.v2.repositorySources.get.queryOptions({
							input: { projectId, hostId: sourceHostId },
							context: { silent: true },
						}),
						enabled: Boolean(projectId && sourceHostId),
					})).pipe(
						Stream.map((query) => query.data?.sources),
						Stream.changes,
						Stream.map((sources) => NewTaskMessage.ChangedSources({ sources })),
					),
			),
		]
	},
	view: (h, model) => {
		const { props } = h
		const { existingTaskId } = props
		const derived = derive(props, model)
		const { host, hostsReady, hosts, existing, latestExisting, copy, targetName, blocker, settings, catalog } =
			derived
		const taskSidebarOpen = h.reads.ui.taskSidebarOpen
		const hostId = host?.host.host_id ?? null
		const { ticket } = model
		const targetAnchorId = h.id('target-anchor')
		const hostAnchorId = h.id('host-anchor')
		const directoryAnchorId = h.id('directory-anchor')
		const sizeAnchorId = h.id('task-size-anchor')

		const strip = h.div.class('envstrip').children(
			derived.moved && derived.directoryTask
				? h.button
						.key('directory')
						.attrs({ id: directoryAnchorId, type: 'button' })
						.attr('title', derived.sessionDirectory ?? undefined)
						.on('click', NewTaskMessage.ClickedDirectoryButton())
						.children(
							Icon(h, 'FolderGit2', FolderGit2, { class: 'i sm', strokeWidth: 1.6 }),
							derived.sessionDirectory ? basename(derived.sessionDirectory) : 'Choose a directory',
							Icon(h, 'ChevronDown', ChevronDown, { class: 'i sm' }),
						)
				: existingTaskId
					? h.span
							.key('directory')
							.children(
								Icon(h, 'FolderGit2', FolderGit2, { class: 'i sm', strokeWidth: 1.6 }),
								latestExisting
									? basename(latestExisting.working_directory)
									: existing.isReady
										? 'No session'
										: 'Loading…',
							)
					: h.button
							.key('target')
							.attrs({ id: targetAnchorId, type: 'button' })
							.on('click', NewTaskMessage.ClickedTargetButton())
							.children(
								Icon(h, 'Folder', Folder, { class: 'i sm', strokeWidth: 1.6 }),
								targetName ?? 'Choose a project',
								Icon(h, 'ChevronDown', ChevronDown, { class: 'i sm' }),
							),
			h.button
				.key('host')
				.attrs({ id: hostAnchorId, type: 'button' })
				.on('click', NewTaskMessage.ClickedHostButton())
				.children(
					HostIcon(h, { host }),
					host ? host.name : hostsReady ? 'No host' : 'Host',
					Icon(h, 'ChevronDown', ChevronDown, { class: 'i sm' }),
				),
			copy && derived.directoryWorktree?.kind === 'available'
				? h.button
						.key('working-copy')
						.attrs({
							type: 'button',
							title: `${copy.title}. Click to ${
								model.inPlace
									? derived.directoryWorktree.repositories > 1
										? 'work in worktrees'
										: 'work in a worktree'
									: 'edit your checkout instead'
							}.`,
						})
						.class('wc')
						.on(
							'click',
							NewTaskMessage.ClickedWorkingCopy({
								inPlace: model.inPlace,
								directory: derived.targetDirectory ?? '',
							}),
						)
						.children(WorkingCopyIcon(h, { branch: copy.branch }), copy.label)
				: copy
					? h.span
							.key('working-copy')
							.class('muted wc')
							.attr('title', derived.copyTitle)
							.children(WorkingCopyIcon(h, { branch: copy.branch }), copy.label)
					: null,
			ticket && !existingTaskId ? IssueChip(h, { ticket }).key('issue') : null,
			existingTaskId
				? null
				: taskSizePicker(h, {
						anchorId: sizeAnchorId,
						size: model.taskSize,
						autoAdvance: model.smallAutoAdvance,
						open: model.sizeMenuOpen,
					}),
		)

		const page = h.main
			.attr('tabindex', '-1')
			.class('main')
			.onMount(ReleasePreviewsOnLeave({ urls: previewsOf(model.files) }))
			.children(
				h.div.key('titlebar').class('titlebar').children(h.span.class('sp')),
				existingTaskId
					? h.div
							.key('hero')
							.class('hero')
							.children(h.h1.children(`New session in ${targetName ?? 'this task'}`))
					: Hero(h, { name: targetName }).key('hero'),
				h.div
					.key('col')
					.class('col')
					.children(
						hostsReady && hosts.length === 0 ? NoHostsNotice(h).key('no-hosts') : null,
						Composer(h, {
							key: 'composer',
							props: {
								value: model.draft,
								placeholder:
									blocker ??
									(ticket && !existingTaskId
										? `Add instructions for ${ticketLabel(ticket)}, or send to start`
										: 'Ask the agent to do anything'),
								disabled: model.launching,
								submitDisabled: Boolean(blocker),
								attachments: { files: model.files },
								submitLabel: existingTaskId ? 'Start session' : 'Start task',
								settings,
								catalog,
								usage: host
									? { hostName: host.name, limits: host.host.coding_agent_usage_limits?.claude }
									: undefined,
								autoFocus: true,
								commands: slashCommandsOf({
									rows: model.slashRows?.data,
									discoveryEnabled: model.discoveryEnabled,
									hostId,
									workspacePath: derived.composerDirectory,
									agent: settings.agent,
								}),
								canAddIssue: !existingTaskId,
								hasIssue: Boolean(ticket) && !existingTaskId,
								mentionScope: {
									taskId: existingTaskId ?? null,
									hostId,
									directory: derived.composerDirectory,
								},
							},
							onEmit: {
								RequestedChange: ({ value }) => NewTaskMessage.RequestedChangeComposer({ value }),
								RequestedSubmit: () => NewTaskMessage.RequestedSubmitComposer(),
								RequestedStop: () => undefined,
								RequestedInterruptAndSend: () => undefined,
								RequestedCompact: () => undefined,
								RequestedHandoff: () => undefined,
								RequestedClearChip: () => undefined,
								RequestedMultiplayer: () => undefined,
								RequestedSettings: ({ settings: next }) =>
									NewTaskMessage.RequestedSettingsComposer({ settings: next }),
								RequestedAddFiles: ({ files }) => NewTaskMessage.RequestedAddFilesComposer({ files }),
								RequestedRetryAttachment: ({ entry }) =>
									NewTaskMessage.RequestedRetryAttachmentComposer({ entry }),
								RequestedRemoveAttachment: ({ id }) =>
									NewTaskMessage.RequestedRemoveAttachmentComposer({ id }),
								RequestedAddIssue: ({ provider }) =>
									NewTaskMessage.RequestedAddIssueComposer({ provider }),
								RequestedToast: ({ text }) => NewTaskMessage.RequestedToastComposer({ text }),
							},
							slots: { above: strip },
						}),
					),
				TargetMenu(h, {
					key: 'target-menu',
					props: {
						anchorId: targetAnchorId,
						open: model.menu === 'target',
						host,
						target: derived.effectiveTarget,
					},
					onEmit: {
						Picked: ({ target }) => NewTaskMessage.PickedTargetMenu({ target }),
						RequestedClose: () => NewTaskMessage.RequestedCloseTargetMenu(),
					},
				}),
				HostMenu(h, {
					key: 'host-menu',
					props: {
						anchorId: hostAnchorId,
						open: model.menu === 'host',
						selectedId: host?.host.host_id ?? null,
					},
					onEmit: {
						Picked: ({ hostId: picked }) => NewTaskMessage.PickedHostMenu({ hostId: picked }),
						RequestedClose: () => NewTaskMessage.RequestedCloseHostMenu(),
					},
				}),
				DirectoryMenu(h, {
					key: 'directory-menu',
					props: {
						anchorId: directoryAnchorId,
						open: model.menu === 'directory',
						host,
						selected: derived.sessionDirectory,
					},
					onEmit: {
						Picked: ({ path }) => NewTaskMessage.PickedDirectoryMenu({ path }),
						RequestedClose: () => NewTaskMessage.RequestedCloseDirectoryMenu(),
					},
				}),
				model.issueDialog
					? IssueDialog(h, {
							key: 'issue-dialog',
							props: {
								provider: model.issueDialog,
								projectRepository: githubFullName(
									derived.targetProject?.repositories.find((repository) => repository.default)
										?.repositoryIdentity,
								),
							},
							onEmit: {
								Attached: ({ ticket: attached }) =>
									NewTaskMessage.AttachedIssueDialog({ ticket: attached }),
								RequestedClose: () => NewTaskMessage.RequestedCloseIssueDialog(),
							},
						})
					: null,
			)

		return existingTaskId
			? h.div
					.class('task-layout')
					.onMount(
						WatchNarrowSidebar({ active: taskSidebarOpen }).pipe(
							Mount.map(() => NewTaskMessage.PressedEscapeNarrowSidebar()),
						),
					)
					.children(
						WiredTaskNavigation(h, { key: 'navigation', props: { taskId: existingTaskId } }),
						taskSidebarOpen
							? h.button
									.key('scrim')
									.attrs({ type: 'button', 'aria-label': 'Close task navigation' })
									.class('task-nav-scrim')
									.on('click', NewTaskMessage.ClickedToggleTaskNavigation())
							: null,
						h.div
							.key('content')
							.class('task-content')
							.children(
								h.div
									.key('bar')
									.class('task-content-bar')
									.children(
										h.button
											.attrs({
												type: 'button',
												'aria-label': 'Open task navigation',
												'aria-expanded': String(taskSidebarOpen),
											})
											.class('iconbtn')
											.on('click', NewTaskMessage.ClickedToggleTaskNavigation())
											.children(Icon(h, 'PanelLeft', PanelLeft, { class: 'i' })),
										h.span.class('t').children(existing.task?.name ?? null),
									),
								page.key('page'),
							),
					)
			: page
	},
})
