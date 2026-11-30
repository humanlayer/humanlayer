import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Task } from '@humanlayer/db/tables/tasks'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { heldStream, storeStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Queue, Schema, Stream } from 'effect'
import { MessageSquare, PanelLeft, PanelRightClose } from 'lucide'

import { TaskDiffProvider } from '@/components/diffs/task-diff-context.ui'
import { TaskDiffScope, TaskDiffVisibilityStoreProvider } from '@/components/diffs/TaskDiffScope.ui'
import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { hrefOf, navigate, readRouter } from '@/effect-ui/router.ui'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import { setTerminalOpenEffect } from '@/hooks/task-detail/useTaskTerminal.ui'
import { type TaskPermissions, signedInTaskPermissionsStream, taskPermissionsOf } from '@/hooks/useTaskPermissions.ui'
import { ArtifactView } from '@/minimalist/components/ArtifactPanel.ui'
import { PullRequestPanel } from '@/minimalist/components/PullRequestPanel.ui'
import { ResizeHandle } from '@/minimalist/components/ResizeHandle.ui'
import { ReviewPanel } from '@/minimalist/components/ReviewPanel.ui'
import { TerminalPanel } from '@/minimalist/components/TerminalPanel.ui'
import { ThreadView } from '@/minimalist/components/ThreadView.ui'
import { WiredTaskNavigation } from '@/minimalist/components/WiredTaskNavigation.ui'
import { WorkspaceSetup } from '@/minimalist/components/WorkspaceSetup.ui'
import {
	isGrantedPrompter,
	multiplayerPromptingEnabledStream,
	sessionAccessOf,
	sessionTaskOf,
	sharingClockStream,
	sharingWindowKeys,
} from '@/minimalist/lib/access.ui'
import { isMinimalistDark, systemDarkStream } from '@/minimalist/lib/color-scheme.ui'
import { canReview } from '@/minimalist/lib/data'
import { artifactsOfTaskStream, taskOf, taskRowStream, taskSessionsStream } from '@/minimalist/lib/data.ui'
import {
	chooseTaskSession,
	rememberedSession,
	rememberSession,
	type TaskNavigationSearch,
} from '@/minimalist/lib/task-navigation'
import { closeTaskPr, taskNavigationSearchStream, taskRelinkStream } from '@/minimalist/lib/task-navigation.ui'
import { taskTerminalStream, terminalShortcutStream, toggleTaskTerminalEffect } from '@/minimalist/lib/terminal.ui'
import { linkRequest, type PanelRequest } from '@/minimalist/lib/thread-panel'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'

type TaskRead = Stream.Success<ReturnType<typeof taskRowStream>>
type SessionsRead = Stream.Success<ReturnType<typeof taskSessionsStream>>
type TaskTerminal = Stream.Success<ReturnType<typeof taskTerminalStream>>

const NAV_QUERY = '(max-width: 1050px)'
const PANEL_QUERY = '(max-width: 1200px)'

const Access = Schema.Struct({
	userId: Schema.UndefinedOr(Schema.String),
	permissions: opaque<TaskPermissions>(),
})

// A live read that has not delivered yet: the hook's first render, before its rows arrive.
const pending = <A extends { readonly isReady: boolean }>(read: A): A => ({ ...read, isReady: false })

// What a link asks the side panel for is worked out again only when one of these changes, as the hook's `useMemo` was.
type FocusDeps = {
	readonly search: TaskNavigationSearch
	readonly artifacts: ReadonlyArray<TaskArtifact>
	readonly task: object | null
	readonly relink: number | undefined
}

type FocusInput = {
	readonly search: TaskNavigationSearch
	readonly artifacts: ReadonlyArray<TaskArtifact>
	readonly taskRead: TaskRead
	readonly relink: number | undefined
	readonly focus: PanelRequest | null
	readonly focusDeps: FocusDeps
}

const refocused = (input: FocusInput): { focus: PanelRequest | null; focusDeps: FocusDeps } => {
	const task = input.taskRead.data?.[0] ?? null
	const previous = input.focusDeps
	if (
		previous.search === input.search &&
		previous.artifacts === input.artifacts &&
		previous.task === task &&
		previous.relink === input.relink
	) {
		return { focus: input.focus, focusDeps: previous }
	}
	return {
		focus: linkRequest(input.search, input.artifacts, Boolean(task && canReview(task))),
		focusDeps: { search: input.search, artifacts: input.artifacts, task, relink: input.relink },
	}
}

const TaskPageMessage = UiSchema.TaggedEnum({
	ChangedTask: { read: opaque<TaskRead>() },
	ChangedSessions: { read: opaque<SessionsRead>() },
	ChangedArtifacts: { artifacts: opaque<ReadonlyArray<TaskArtifact>>() },
	ChangedSearch: { search: opaque<TaskNavigationSearch>() },
	ChangedRelink: { relink: Schema.UndefinedOr(Schema.Number) },
	ChangedTerminal: { terminal: opaque<TaskTerminal>() },
	ChangedCompact: { compact: Schema.Boolean },
	ChangedSystemDark: { systemDark: Schema.Boolean },
	ChangedAccess: { access: Access },
	ChangedPromptingEnabled: { enabled: Schema.Boolean },
	TickedAccessClock: { now: Schema.Number },
	PressedEscape: {},
	PressedTerminalShortcut: {},
	ClickedOpenTaskNavigation: {},
	ClickedTaskNavScrim: {},
	ClickedToggleRightPanel: {},
	ClickedCloseSessionPanel: {},
	ClickedRightScrim: {},
	ClickedClosePullRequestPanel: {},
	ClickedOpenDraft: { draftId: Schema.String },
	ClickedNewSession: { taskId: Schema.String },
	RequestedCloseTerminalPanel: {},
	RequestedToastTerminalPanel: { text: Schema.String },
	RequestedToastPullRequestPanel: { text: Schema.String },
	RequestedToastTaskReview: { text: Schema.String },
})
type TaskPageMessageType = typeof TaskPageMessage.Type

const ToggleTerminal = Command.make(
	'app/minimalist/TaskPage/ToggleTerminal',
	{ args: { taskId: Schema.String, blocked: Schema.NullOr(Schema.String), open: Schema.Boolean } },
	({ taskId, blocked, open }) => toggleTaskTerminalEffect(taskId, { blocked, open }).pipe(Effect.as(Component.noop)),
)

const CloseTerminal = Command.make(
	'app/minimalist/TaskPage/CloseTerminal',
	{ args: { taskId: Schema.String } },
	({ taskId }) => setTerminalOpenEffect(taskId, false).pipe(Effect.as(Component.noop)),
)

const ClosePullRequest = Command.make(
	'app/minimalist/TaskPage/ClosePullRequest',
	{
		args: {
			taskId: Schema.String,
			sessionId: Schema.optional(Schema.String),
			search: opaque<TaskNavigationSearch>(),
		},
	},
	({ taskId, sessionId, search }) => closeTaskPr({ taskId, sessionId, search }).pipe(Effect.as(Component.noop)),
)

const OpenDraft = Command.make(
	'app/minimalist/TaskPage/OpenDraft',
	{ args: { draftId: Schema.String } },
	({ draftId }) => navigate({ to: '/tasks/new', search: { draftId } }).pipe(Effect.as(Component.noop)),
)

const StartSession = Command.make(
	'app/minimalist/TaskPage/StartSession',
	{ args: { taskId: Schema.String } },
	({ taskId }) => navigate({ to: '/', search: { task: taskId } }).pipe(Effect.as(Component.noop)),
)

const isPlainLeftClick = (click: {
	readonly button: number
	readonly ctrl: boolean
	readonly meta: boolean
	readonly shift: boolean
	readonly alt: boolean
}) => click.button === 0 && !click.ctrl && !click.meta && !click.shift && !click.alt

// Closes the drawer on Escape while one covers the page.
const escapeStream = (): Stream.Stream<void> =>
	Stream.callback<void>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const onKey = (event: KeyboardEvent) => {
					if (event.key === 'Escape') {
						Queue.offerUnsafe(queue, undefined)
					}
				}
				window.addEventListener('keydown', onKey)
				return () => window.removeEventListener('keydown', onKey)
			}),
			(stop) => Effect.sync(stop),
		),
	)

const mediaStream = (query: string): Stream.Stream<boolean> =>
	storeStream({
		subscribe: (changed) => {
			const list = matchMedia(query)
			list.addEventListener('change', changed)
			return () => list.removeEventListener('change', changed)
		},
		read: () => matchMedia(query).matches,
	})

const DrawerFocusProps = Schema.Struct({ narrowNav: Schema.Boolean })

// While a drawer covers the page: focus moves into it, and back to where it came from when it closes. Draw it only
// while the drawer is open, and key it on the task sidebar, as the effect's dependencies were.
const DrawerFocus = Html.component({
	name: 'TaskPageDrawerFocus',
	props: DrawerFocusProps,
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: () => ({}),
	update: {},
	subscriptions: ({ props }) => [
		Subscription.make('drawer-focus', [props.narrowNav], ([narrowNav]) =>
			heldStream({
				hold: () => {
					const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
					const selector = narrowNav ? '.task-nav' : '.task-right:not([hidden])'
					const frame = requestAnimationFrame(() =>
						document.querySelector<HTMLElement>(`${selector} button, ${selector} a`)?.focus(),
					)
					return () => {
						cancelAnimationFrame(frame)
						if (opener?.isConnected && opener.getClientRects().length) {
							opener.focus()
						} else {
							document.querySelector<HTMLElement>('.task-primary:not([hidden])')?.focus()
						}
					}
				},
			}),
		),
	],
	view: (h) => h.text(''),
})

const TaskReviewEvents = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })
const TaskReviewMessage = UiSchema.TaggedEnum({ RequestedToastReviewPanel: { text: Schema.String } })

// The Changes tab: the review panel with the diff streams the task's scope made. It sits below the scope, so it reads them.
const TaskReview = Html.component({
	name: 'TaskPageReview',
	props: Schema.Struct({
		task: opaque<Task>(),
		sessionId: Schema.NullOr(Schema.String),
		focus: Schema.NullOr(opaque<PanelRequest>()),
		dark: Schema.Boolean,
	}),
	model: Schema.Struct({}),
	message: TaskReviewMessage,
	events: TaskReviewEvents,
	restore: false,
	reads: {
		taskDiff: { owner: TaskDiffProvider, optional: true },
		visibility: { owner: TaskDiffVisibilityStoreProvider, optional: true },
	},
}).make({
	init: () => ({}),
	update: {
		RequestedToastReviewPanel: ($, { text }) => $.emit(TaskReviewEvents.RequestedToast({ text })),
	},
	view: (h) => {
		const resource = h.reads.taskDiff
		const visibilityStore = h.reads.visibility
		if (!resource || !visibilityStore) {
			return h.text('')
		}
		const { task, sessionId, focus, dark } = h.props
		return ReviewPanel(h, {
			props: { task, sessionId, focus, resource, visibilityStore, dark },
			onEmit: { RequestedToast: ({ text }) => TaskReviewMessage.RequestedToastReviewPanel({ text }) },
		})
	},
})

const hero = (h: Html.H<TaskPageMessageType>) => h.div.class('hero')

// Why the task has no session to show, and the way on.
const NoSession = (
	h: Html.H<TaskPageMessageType>,
	input: { readonly task: Task | null; readonly isReady: boolean; readonly requestedSession: string | undefined },
) => {
	const { task, isReady, requestedSession } = input
	const main = h.main.key('no-session').class('main')
	if (!isReady) {
		return main.children(hero(h).children(h.div.class('boot-mark')))
	}
	if (!task) {
		return main.children(
			hero(h).children(h.h1.class('status').children("This task doesn't exist or isn't shared with you")),
		)
	}
	if (requestedSession) {
		return main.children(
			hero(h).children(h.h1.class('status').children("This session doesn't exist or isn't shared with you")),
		)
	}
	if (task.is_draft) {
		return main.children(
			hero(h).children(
				h.h1.class('status').children('This task is a draft'),
				h.a
					.attr('href', hrefOf({ to: '/tasks/new', search: { draftId: task.id } }))
					.class('btn')
					.on(
						'click',
						(click) =>
							isPlainLeftClick(click)
								? TaskPageMessage.ClickedOpenDraft({ draftId: task.id })
								: undefined,
						{ preventDefault: true },
					)
					.children('Open the draft'),
			),
		)
	}
	return main.children(
		hero(h).children(
			h.h1.class('status').children('No sessions yet'),
			h.a
				.attr('href', hrefOf({ to: '/', search: { task: task.id } }))
				.class('btn')
				.on(
					'click',
					(click) =>
						isPlainLeftClick(click) ? TaskPageMessage.ClickedNewSession({ taskId: task.id }) : undefined,
					{ preventDefault: true },
				)
				.children('New session'),
		),
		h.div
			.class('scroll')
			.children(
				h.div
					.class('col')
					.children(WorkspaceSetup(h, { props: { taskId: task.id, waitingForWorkspace: false } })),
			),
	)
}

const TaskPageModel = Schema.Struct({
	taskRead: opaque<TaskRead>(),
	sessionsRead: opaque<SessionsRead>(),
	artifacts: opaque<ReadonlyArray<TaskArtifact>>(),
	search: opaque<TaskNavigationSearch>(),
	relink: Schema.UndefinedOr(Schema.Number),
	terminal: opaque<TaskTerminal>(),
	compact: Schema.Boolean,
	systemDark: Schema.Boolean,
	access: Access,
	promptingEnabled: Schema.Boolean,
	accessNow: Schema.Number,
	// Keep readers mounted after a visit: switching destinations must not discard a comment draft.
	visited: Schema.Array(Schema.String),
	focus: Schema.NullOr(opaque<PanelRequest>()),
	focusDeps: opaque<FocusDeps>(),
})
type TaskPageModelType = typeof TaskPageModel.Type

const NO_ARTIFACTS: ReadonlyArray<TaskArtifact> = []

// What the task page works out from the task, its sessions and the address; the shared UI state is added in `view`.
const derive = (
	model: TaskPageModelType,
	props: { readonly taskId: string; readonly sessionId?: string | undefined },
) => {
	const { task, sessions, isReady } = taskOf(model.taskRead, model.sessionsRead)
	const session = chooseTaskSession(sessions, props.sessionId, rememberedSession(props.taskId))
	const { canSendPrompt } = sessionAccessOf(
		session ?? undefined,
		model.access.userId,
		model.access.permissions,
		model.promptingEnabled,
		model.accessNow,
	)
	const targetSessionId = session && !session.archived && canSendPrompt ? session.id : null
	const { search } = model
	const reviewable = Boolean(task && canReview(task))
	const changes = reviewable && Boolean(search.view === 'changes' || search.diffFileId || search.diffCommentId)
	const hasArtifact = Boolean(search.artifactId && !changes)
	const pr = Boolean(search.pr && reviewable)
	const sessionVisible = !changes && (!hasArtifact || !pr)
	return { task, session, isReady, reviewable, targetSessionId, changes, hasArtifact, pr, sessionVisible }
}

/**
 * One task: its navigation, its session (or why there is none), the documents it holds, its changes and its pull request.
 * Draw it under a `UiProvider`; the layout is wrapped in the task's diff scope (`TaskDiffScope`) once the task has a
 * session or a diff to review:
 *   MinimalistTaskPage(h, { props: { taskId, sessionId? } })
 */
export const MinimalistTaskPage = Html.component({
	name: 'MinimalistTaskPage',
	props: Schema.Struct({ taskId: Schema.String, sessionId: Schema.optional(Schema.String) }),
	model: TaskPageModel,
	message: TaskPageMessage,
	restore: false,
	reads: { ui: UiProvider },
}).make({
	init: ({ props }) => {
		const { location } = readRouter().state
		// SAFETY: the router parses search params into an object, as `useSearch` assumed.
		const search = location.search as TaskNavigationSearch
		const relink = (location.state as { relink?: number }).relink
		return {
			taskRead: pending(noLiveQueryRead()),
			sessionsRead: pending(noLiveQueryRead()),
			artifacts: NO_ARTIFACTS,
			search,
			relink,
			terminal: { storageKey: `task-${props.taskId}`, directory: null, blocked: null, open: false },
			compact: matchMedia(PANEL_QUERY).matches,
			systemDark: false,
			access: { userId: undefined, permissions: taskPermissionsOf(undefined, undefined, undefined, undefined) },
			promptingEnabled: false,
			accessNow: Date.now(),
			visited: search.artifactId ? [search.artifactId] : [],
			focus: null,
			focusDeps: { search: { ...search }, artifacts: [], task: null, relink: undefined },
		}
	},
	update: {
		ChangedTask: ($, { read }) => $.evolve({ taskRead: read, ...refocused({ ...$.model, taskRead: read }) }),
		ChangedSessions: ($, { read }) => $.evolve({ sessionsRead: read }),
		ChangedArtifacts: ($, { artifacts }) => $.evolve({ artifacts, ...refocused({ ...$.model, artifacts }) }),
		ChangedSearch: ($, { search }) =>
			$.evolve({
				search,
				visited: (visited) =>
					search.artifactId && !visited.includes(search.artifactId)
						? [...visited, search.artifactId]
						: visited,
				...refocused({ ...$.model, search }),
			}),
		ChangedRelink: ($, { relink }) => $.evolve({ relink, ...refocused({ ...$.model, relink }) }),
		ChangedTerminal: ($, { terminal }) => $.evolve({ terminal }),
		ChangedCompact: ($, { compact }) => $.evolve({ compact }),
		ChangedSystemDark: ($, { systemDark }) => $.evolve({ systemDark }),
		ChangedAccess: ($, { access }) => $.evolve({ access }),
		ChangedPromptingEnabled: ($, { enabled }) => $.evolve({ promptingEnabled: enabled }),
		TickedAccessClock: ($, { now }) => $.evolve({ accessNow: now }),
		PressedEscape: ($) => {
			const { taskSidebarOpen, panelOpen } = $.reads.ui
			if (taskSidebarOpen && matchMedia(NAV_QUERY).matches) {
				return $.send(UiProvider, UiStateMessage.ToggledTaskSidebar())
			}
			if (panelOpen && matchMedia(PANEL_QUERY).matches) {
				return $.send(UiProvider, UiStateMessage.ToggledPanel())
			}
			return $.model
		},
		PressedTerminalShortcut: ($) =>
			$.run(
				ToggleTerminal.make({
					taskId: $.props.taskId,
					blocked: $.model.terminal.blocked,
					open: $.model.terminal.open,
				}),
			),
		ClickedOpenTaskNavigation: ($) => $.send(UiProvider, UiStateMessage.ToggledTaskSidebar()),
		ClickedTaskNavScrim: ($) => $.send(UiProvider, UiStateMessage.ToggledTaskSidebar()),
		ClickedToggleRightPanel: ($) => $.send(UiProvider, UiStateMessage.ToggledPanel()),
		ClickedCloseSessionPanel: ($) => $.send(UiProvider, UiStateMessage.ToggledPanel()),
		ClickedRightScrim: ($) => $.send(UiProvider, UiStateMessage.ToggledPanel()),
		ClickedClosePullRequestPanel: ($) =>
			$.run(
				ClosePullRequest.make({
					taskId: $.props.taskId,
					sessionId: derive($.model, $.props).session?.id,
					search: $.model.search,
				}),
			),
		ClickedOpenDraft: ($, { draftId }) => $.run(OpenDraft.make({ draftId })),
		ClickedNewSession: ($, { taskId }) => $.run(StartSession.make({ taskId })),
		RequestedCloseTerminalPanel: ($) => $.run(CloseTerminal.make({ taskId: $.props.taskId })),
		RequestedToastTerminalPanel: ($, { text }) => $.send(UiProvider, UiStateMessage.ShowedToast({ text })),
		RequestedToastPullRequestPanel: ($, { text }) => $.send(UiProvider, UiStateMessage.ShowedToast({ text })),
		RequestedToastTaskReview: ($, { text }) => $.send(UiProvider, UiStateMessage.ShowedToast({ text })),
	},
	subscriptions: ({ props, model }) => {
		const { session } = derive(model, props)
		const granted = session !== null && isGrantedPrompter(session, model.access.userId)
		const accessWindow = session ? sharingWindowKeys(session) : { startedAt: null, expiresAt: null }
		return [
			Subscription.make('task', [props.taskId], ([taskId]) =>
				taskRowStream(taskId).pipe(Stream.map((read) => TaskPageMessage.ChangedTask({ read }))),
			),
			Subscription.make('sessions', [props.taskId], ([taskId]) =>
				taskSessionsStream(taskId).pipe(Stream.map((read) => TaskPageMessage.ChangedSessions({ read }))),
			),
			Subscription.make('artifacts', [props.taskId], ([taskId]) =>
				artifactsOfTaskStream(taskId).pipe(
					Stream.map((artifacts) => TaskPageMessage.ChangedArtifacts({ artifacts })),
				),
			),
			Subscription.make(
				'search',
				taskNavigationSearchStream().pipe(Stream.map((search) => TaskPageMessage.ChangedSearch({ search }))),
			),
			Subscription.make(
				'relink',
				taskRelinkStream().pipe(Stream.map((relink) => TaskPageMessage.ChangedRelink({ relink }))),
			),
			Subscription.make('terminal', [props.taskId], ([taskId]) =>
				taskTerminalStream(taskId).pipe(
					Stream.map((terminal) => TaskPageMessage.ChangedTerminal({ terminal })),
				),
			),
			Subscription.make(
				'terminal-shortcut',
				terminalShortcutStream().pipe(Stream.map(() => TaskPageMessage.PressedTerminalShortcut())),
			),
			Subscription.make(
				'compact',
				mediaStream(PANEL_QUERY).pipe(Stream.map((compact) => TaskPageMessage.ChangedCompact({ compact }))),
			),
			Subscription.make(
				'system-dark',
				systemDarkStream().pipe(Stream.map((systemDark) => TaskPageMessage.ChangedSystemDark({ systemDark }))),
			),
			Subscription.make(
				'access',
				[session?.task_id ?? null, session?.resource_owner_user_id ?? null],
				([taskId, ownerId]) =>
					signedInTaskPermissionsStream(
						taskId === null || ownerId === null
							? undefined
							: sessionTaskOf({ task_id: taskId, resource_owner_user_id: ownerId }),
					).pipe(Stream.map((access) => TaskPageMessage.ChangedAccess({ access }))),
			),
			Subscription.make(
				'prompting-enabled',
				multiplayerPromptingEnabledStream().pipe(
					Stream.map((enabled) => TaskPageMessage.ChangedPromptingEnabled({ enabled })),
				),
			),
			// Only a teammate on the list loses access with time, so only they wait on the clock.
			granted &&
				Subscription.make(
					'access-clock',
					[accessWindow.startedAt, accessWindow.expiresAt],
					([startedAt, expiresAt]) =>
						sharingClockStream({ startedAt, expiresAt, tick: false }).pipe(
							Stream.map((now) => TaskPageMessage.TickedAccessClock({ now })),
						),
				),
			Subscription.make('escape', escapeStream().pipe(Stream.map(() => TaskPageMessage.PressedEscape()))),
			session &&
				!session.archived &&
				Subscription.make('remember-session', [props.taskId, session.id], ([taskId, sessionId]) =>
					heldStream({
						hold: () => {
							rememberSession(taskId, sessionId)
							return () => undefined
						},
					}),
				),
		]
	},
	view: (h, model) => {
		const { taskId, sessionId } = h.props
		const { taskSidebarOpen, panelOpen, theme } = h.reads.ui
		const { task, session, isReady, reviewable, targetSessionId, changes, hasArtifact, pr, sessionVisible } =
			derive(model, h.props)
		const { search, terminal, compact, visited, focus, artifacts } = model
		const artifactId = search.artifactId
		const sessionRead = sessionVisible && (!hasArtifact || !compact || panelOpen)
		const dark = isMinimalistDark(theme, model.systemDark)
		const narrowNav = taskSidebarOpen && matchMedia(NAV_QUERY).matches
		const drawerOpen = narrowNav || (panelOpen && compact && (hasArtifact || pr))
		const noSession = !hasArtifact && !changes

		const content = h.div
			.key('content')
			.class(
				'task-content',
				hasArtifact && 'reading-artifact',
				changes && 'reading-changes',
				pr && 'showing-pr',
				panelOpen && 'right-open',
			)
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
							.on('click', TaskPageMessage.ClickedOpenTaskNavigation())
							.children(Icon(h, 'PanelLeft', PanelLeft, { class: 'i' })),
						h.span.class('t').children(task?.name ?? null),
						h.span.class('sp'),
						(hasArtifact && session) || pr
							? h.button
									.attrs({
										type: 'button',
										'aria-label': pr ? 'Open pull request panel' : 'Open session panel',
									})
									.class('btn ghost')
									.on('click', TaskPageMessage.ClickedToggleRightPanel())
									.children(
										Icon(h, 'MessageSquare', MessageSquare, { class: 'i sm' }),
										pr ? 'Pull requests' : 'Session',
									)
							: null,
					),
				// This position never changes when moving a session between main and right.
				h.div
					.key('thread')
					.class('task-thread', hasArtifact ? 'task-right' : 'task-primary')
					.attrs({ tabindex: '-1', 'aria-label': hasArtifact ? 'Companion session' : 'Session' })
					.attr('hidden', sessionVisible ? undefined : '')
					.children(
						session
							? ThreadView(h, {
									key: session.id,
									props: {
										sessionId: session.id,
										taskManaged: true,
										visible: sessionRead,
										workspaceFocused: search.focus === 'workspace',
									},
								})
							: null,
						!session && noSession ? NoSession(h, { task, isReady, requestedSession: sessionId }) : null,
						terminal.open && terminal.directory
							? TerminalPanel(h, {
									props: { storageKey: terminal.storageKey, directory: terminal.directory, dark },
									onEmit: {
										RequestedClose: () => TaskPageMessage.RequestedCloseTerminalPanel(),
										RequestedToast: ({ text }) =>
											TaskPageMessage.RequestedToastTerminalPanel({ text }),
									},
								})
							: null,
						hasArtifact
							? ResizeHandle(h, { key: 'thread-resize', props: { pane: 'task-right', edge: 'left' } })
							: null,
					),
				task
					? visited.map((id) => {
							const artifact = artifacts.find((entry) => entry.id === id)
							return h.main
								.key(`artifact:${id}`)
								.class('main task-primary task-artifact')
								.attrs({ tabindex: '-1', 'aria-label': 'Artifact' })
								.attr('hidden', !hasArtifact || artifactId !== id ? '' : undefined)
								.children(
									artifact
										? ArtifactView(h, {
												task,
												artifact,
												sessionId: targetSessionId,
												focus: focus?.tab === `artifact:${id}` ? focus : undefined,
											})
										: h.div
												.class('empty pad')
												.children("This artifact doesn't exist or isn't shared with you."),
								)
						})
					: [],
				task && reviewable
					? h.main
							.key('changes')
							.class('main task-primary task-changes')
							.attrs({ tabindex: '-1', 'aria-label': 'Changes' })
							.attr('hidden', changes ? undefined : '')
							.children(
								TaskReview(h, {
									props: {
										task,
										sessionId: targetSessionId,
										focus: focus?.tab === 'review' ? focus : null,
										dark,
									},
									onEmit: {
										RequestedToast: ({ text }) =>
											TaskPageMessage.RequestedToastTaskReview({ text }),
									},
								}),
							)
					: null,
				pr && task
					? h.aside
							.key('pr')
							.class('task-right task-pr')
							.attr('aria-label', 'Pull requests')
							.children(
								h.div.class('phead').children(
									h.span.children('Pull requests'),
									h.span.class('sp'),
									h.button
										.attrs({ type: 'button', 'aria-label': 'Close pull request panel' })
										.class('iconbtn')
										.on('click', TaskPageMessage.ClickedClosePullRequestPanel())
										.children(Icon(h, 'PanelRightClose', PanelRightClose, { class: 'i' })),
								),
								PullRequestPanel(h, {
									props: { taskId: task.id, sessionId: targetSessionId },
									onEmit: {
										RequestedToast: ({ text }) =>
											TaskPageMessage.RequestedToastPullRequestPanel({ text }),
									},
								}),
								ResizeHandle(h, { key: 'pr-resize', props: { pane: 'task-right', edge: 'left' } }),
							)
					: null,
				hasArtifact && session && !pr
					? h.button
							.key('close-session-panel')
							.attrs({ type: 'button', 'aria-label': 'Close session panel' })
							.class('task-right-close iconbtn')
							.on('click', TaskPageMessage.ClickedCloseSessionPanel())
							.children(Icon(h, 'PanelRightClose', PanelRightClose, { class: 'i' }))
					: null,
				panelOpen && (hasArtifact || pr)
					? h.button
							.key('right-scrim')
							.attrs({ type: 'button', 'aria-label': 'Close right panel' })
							.class('task-right-scrim')
							.on('click', TaskPageMessage.ClickedRightScrim())
					: null,
			)

		// The navigation sits inside the diff scope too, so its Changes row can count lines.
		const layout = (body: typeof content) =>
			h.div
				.class('task-layout')
				.children(
					WiredTaskNavigation(h, { props: { taskId, sessionId: session?.id } }),
					taskSidebarOpen
						? h.button
								.key('task-nav-scrim')
								.attrs({ type: 'button', 'aria-label': 'Close task navigation' })
								.class('task-nav-scrim')
								.on('click', TaskPageMessage.ClickedTaskNavScrim())
						: null,
					body,
					drawerOpen ? DrawerFocus(h, { key: String(taskSidebarOpen), props: { narrowNav } }) : null,
				)

		const page = layout(content)
		if (task && (session || reviewable)) {
			return TaskDiffScope(h, {
				key: taskId,
				props: { taskId },
				slots: {
					children: page,
					loading: layout(h.div.key('content').class('main').children(h.div.class('boot-mark'))),
					missing: page,
				},
			})
		}
		return page
	},
})
