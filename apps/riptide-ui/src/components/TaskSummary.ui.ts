import { Command, Component, Mount, Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { deriveWorkspaceView, type WorkspaceView } from '@humanlayer/db/utils/workspace-view'
import type { WorkspaceSpec, WorkspaceState } from '@humanlayer/schemas/effect/workspace'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '@humanlayer/ui/components/avatar.ui'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	type DropdownMenuParts,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from '@humanlayer/ui/components/dropdown-menu.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { cn } from '@humanlayer/ui/lib/utils'
import { eq } from '@tanstack/db'
import { Effect, Queue, Schema, Stream } from 'effect'
import {
	ArrowRight,
	Bell,
	BellOff,
	Check,
	Copy,
	Folder,
	FolderOpen,
	Link,
	Pencil,
	Share,
	SquareTerminal,
	Users,
	X,
} from 'lucide'
import { toast } from 'sonner'

import { AuthBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { apiQueryStream, readApi } from '@/effect-ui/query.ui'
import { recentDirectoriesOf, recentDirectoriesStream } from '@/hooks/live-queries/useRecentDirectories.ui'
import {
	type TaskWorkspaceSetupState,
	taskWorkspaceSetupStateStream,
	taskWorkspaceViewOf,
} from '@/hooks/live-queries/useTaskWorkspaceView.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import type { OrgMember } from '@/hooks/useOrgMembers.ui'
import { buildTaskActions } from '@/hooks/useTaskActions'
import {
	type TaskUserSettingsRow,
	taskSettingsActionsOf,
	taskSettingsOf,
	taskUserSettingsStream,
} from '@/hooks/useTaskSettings.ui'
import { openInEditor } from '@/integrations/desktop/editor'
import { captureException } from '@/integrations/sentry/sentry'
import { openExternal } from '@/lib/url-opener'
import { getNextStepButtonLabel } from '@/utils/next-step-labels'
import { copyTaskDeepLink } from '@/utils/sharing-links'

import { DirectorySearchInputWithFilesystem } from './DirectorySearchInputWithFilesystem.ui'
import { PermissionsDialog } from './PermissionsDialog.ui'

export function getOrgMemberDisplay(member: OrgMember): { displayName: string; initials: string } {
	const displayName =
		[member.firstName, member.lastName].filter((part) => part !== undefined && part !== '').join(' ') ||
		member.email
	const initials =
		`${member.firstName?.[0] ?? ''}${member.lastName?.[0] ?? ''}`.toUpperCase() ||
		member.email[0]?.toUpperCase() ||
		'?'
	return { displayName, initials }
}

export interface TaskSummaryTask {
	id: string
	name: string
	slug?: string | null
	default_working_directory: string | null
	ticket_id?: string | null
	ticket_url?: string | null
	organization_id: string
	resource_owner_user_id: string
	workflow_type?: string | null
	/**
	 * Point-in-time workspace snapshot for worktree:now tasks. Drives the
	 * clickable workspace-root row when it spans more than one repo;
	 * single-repo snapshots and legacy (null) tasks render unchanged.
	 */
	workspace_state: WorkspaceState | null
	workspace_spec: WorkspaceSpec | null
	auto_advance_questions_to_research: boolean
	auto_advance_research_to_design: boolean
	auto_advance_plan_to_worktree: boolean
	auto_advance_worktree_to_implementation: boolean
	auto_advance_implementation_to_pr: boolean
	slack_notifications_muted: boolean
}

export function workflowTypeLabel(workflowType: string): string {
	switch (workflowType) {
		case 'rpi':
			return 'RPI'
		case 'outline_only':
			return 'OUTLINE ONLY'
		case 'prd_tdd':
			return 'PRD/TDD'
		case 'oneshot':
			return 'ONESHOT'
		default:
			return workflowType.toUpperCase()
	}
}

// =============================================================================
// Shared pieces
// =============================================================================

const WorkspaceSetupStatus = Schema.Literals(['ready', 'setting_up', 'needs_attention'])

// What `TaskSummaryHandle` was: the page asks the summary to start an editor or to focus the directory field. A new `id`
// is a new request; the one the summary mounts with is not replayed.
const TaskSummaryCommand = Schema.Struct({
	id: Schema.Number,
	action: Schema.Literals(['startEditName', 'startEditDirectory', 'focusDirectoryInput']),
})

type Content<Msg> = View.Content<Msg, never>

const STATUS_CLASSES = {
	ready: 'inline-flex items-center gap-1 border-l border-border pl-2 text-[10px] tracking-[0.08em] text-[var(--terminal-success)]',
	needs_attention:
		'inline-flex items-center gap-1 border-l border-border pl-2 text-[10px] tracking-[0.08em] text-destructive',
	setting_up:
		'inline-flex items-center gap-1 border-l border-border pl-2 text-[10px] tracking-[0.08em] text-[var(--terminal-warning)]',
} as const

const STATUS_LABELS = { ready: 'Ready', needs_attention: 'Needs attention', setting_up: 'Setting up' } as const

const editorWidthStyle = (value: string): Html.Style => ({
	width: `${Math.max(20, value.length) * 0.6 + 4}em`,
	minWidth: '12em',
	maxWidth: '50em',
})

const SHARE_COPY_LINK = 'copy-link'
const SHARE_MANAGE_PERMISSIONS = 'manage-permissions'
const SLACK_TOGGLE = 'toggle-notifications'

const FOCUS_ATTEMPTS = 10
const FOCUS_RETRY_DELAY = '20 millis'

// `autoFocus` on the name field.
const FocusNameInput = Mount.make('FocusTaskNameInput', {}, (node: HTMLInputElement) =>
	Effect.sync(() => node.focus()).pipe(Effect.as(Component.noop)),
)

const focusDirectoryInputIn = (node: HTMLElement) =>
	Effect.gen(function* () {
		for (let attempt = 0; attempt < FOCUS_ATTEMPTS; attempt += 1) {
			const input = node.querySelector('input')
			if (input !== null) {
				input.focus()
				return
			}
			yield* Effect.sleep(FOCUS_RETRY_DELAY)
		}
	})

// One mount for the directory editor's container: it focuses the field (React's `setTimeout(() => ref.focus(), 0)` and the
// handle's `focusDirectoryInput`, once per `focusRequests`), and reports an Escape that the field did not take (the
// container's `onKeyDown`; the field's own handler prevents the default when it closes its dropdown).
const WatchDirectoryEditor = Mount.makeStream(
	'WatchDirectoryEditor',
	{ args: { focusRequests: Schema.Number } },
	(node: HTMLDivElement, _args, changes) =>
		Stream.merge(
			Stream.callback<'Escaped'>((queue) =>
				Effect.acquireRelease(
					Effect.sync(() => {
						const onKeyDown = (event: KeyboardEvent) => {
							if (event.key === 'Escape' && !event.defaultPrevented) {
								Queue.offerUnsafe(queue, 'Escaped')
							}
						}
						node.addEventListener('keydown', onKeyDown)
						return onKeyDown
					}),
					(onKeyDown) => Effect.sync(() => node.removeEventListener('keydown', onKeyDown)),
				),
			),
			changes.pipe(
				Stream.mapEffect(() => focusDirectoryInputIn(node)),
				Stream.drain,
			),
		),
)

// =============================================================================
// Pure presentational component
// =============================================================================

export const TaskSummaryPureProps = Schema.Struct({
	task: opaque<TaskSummaryTask>(),
	workspaceView: Schema.NullOr(opaque<WorkspaceView>()),
	recentDirectories: Schema.Array(Schema.String),
	class: Schema.optional(Schema.String),
	nextStepType: Schema.NullOr(Schema.String),
	nextStepLabelOverride: Schema.optional(Schema.String),
	nextStepVariant: Schema.optional(Schema.Literals(['loud-success-cta', 'outline'])),
	hideActionsAndArtifacts: Schema.Boolean,
	workspaceSetupStatus: Schema.optional(WorkspaceSetupStatus),
	isSharedWithOrg: Schema.Boolean,
	isOwner: Schema.Boolean,
	showSlackNotificationControl: Schema.Boolean,
	slackNotificationsMuted: Schema.Boolean,
	isEditHidden: Schema.Boolean,
	isCreateSessionHidden: Schema.Boolean,
	ownerDisplayName: Schema.optional(Schema.String),
	ownerInitials: Schema.optional(Schema.String),
	ownerProfilePictureUrl: Schema.optional(Schema.String),
	participantMembers: Schema.Array(opaque<OrgMember>()),
	// The React `onOpenOwnerReassignment` being given.
	canReassignOwner: Schema.Boolean,
	displayWorkingDirectory: Schema.NullOr(Schema.String),
	// The React `onToggleTerminal` being given (it was `null` when the terminal cannot be toggled).
	canToggleTerminal: Schema.Boolean,
	isTerminalOpen: Schema.Boolean,
	command: Schema.optional(TaskSummaryCommand),
	// Draws the permissions dialog last in the root (React drew it beside the summary); omit it to draw none.
	permissionsDialog: Schema.optional(Schema.Struct({ isOpen: Schema.Boolean })),
})
type TaskSummaryPureProps = typeof TaskSummaryPureProps.Type

// The callback props, as events. `ChangedEditing` is the handle's `isEditing`.
export const TaskSummaryPureEvents = UiSchema.TaggedEnum({
	RequestedSaveName: { name: Schema.String },
	RequestedSaveDirectory: { directory: Schema.String },
	RequestedOpenPermissions: {},
	RequestedClosePermissions: {},
	RequestedToggleSlackNotifications: {},
	RequestedCopyDirectory: {},
	RequestedOpenDirectory: {},
	RequestedWorkspaceFocus: {},
	RequestedToggleTerminal: {},
	RequestedCreateSession: {},
	RequestedProceedToNextStep: {},
	RequestedOpenOwnerReassignment: {},
	ChangedEditing: { isEditing: Schema.Boolean },
})
type TaskSummaryPureEvents = typeof TaskSummaryPureEvents.Type

const TaskSummaryPureMessage = UiSchema.TaggedEnum({
	ClickedRenameTask: {},
	UpdatedNameInput: { value: Schema.String },
	PressedNameInputKey: { key: Schema.String },
	ClickedSaveName: {},
	ClickedCancelEditName: {},
	ClickedEditDirectory: {},
	UpdatedDirectoryInput: { value: Schema.String },
	ConfirmedDirectoryInput: {},
	ClickedSaveDirectory: {},
	ClickedCancelEditDirectory: {},
	EscapedDirectoryEditor: {},
	EnteredOpenDirectory: {},
	LeftOpenDirectory: {},
	ReceivedCommand: { id: Schema.Number, action: TaskSummaryCommand.fields.action },
	ClickedTicket: { url: Schema.String },
	PickedShareMenuItem: { value: Schema.String },
	PickedSlackMenuItem: { value: Schema.String },
	ClickedOwner: {},
	ClickedWorkspaceRoot: {},
	ClickedViewWorkspace: {},
	ClickedCopyDirectory: {},
	ClickedOpenDirectory: {},
	ClickedToggleTerminal: {},
	ClickedCreateSession: {},
	ClickedProceedToNextStep: {},
	RequestedClosePermissionsDialog: {},
})
type Message = typeof TaskSummaryPureMessage.Type

const TaskSummaryPureModel = Schema.Struct({
	isEditingName: Schema.Boolean,
	editNameValue: Schema.String,
	isEditingDirectory: Schema.Boolean,
	editDirectoryValue: Schema.String,
	isHoveringOpenDir: Schema.Boolean,
	// Bumped to focus the directory field while it is being edited.
	focusRequests: Schema.Number,
	// The id of the last page request taken, so a request the summary mounted with is not taken again.
	handledCommandId: Schema.NullOr(Schema.Number),
})
type Model = typeof TaskSummaryPureModel.Type

type Context = Component.Update<Model, Message, TaskSummaryPureEvents, TaskSummaryPureProps>

const CopyTaskDeepLink = Command.make(
	'app/task-summary/CopyTaskDeepLink',
	{ args: { taskId: Schema.String } },
	({ taskId }) => Effect.tryPromise(() => copyTaskDeepLink(taskId)).pipe(Effect.ignore, Effect.as(Component.noop)),
)

const OpenTicketUrl = Command.make('app/task-summary/OpenTicketUrl', { args: { url: Schema.String } }, ({ url }) =>
	Effect.tryPromise(() => openExternal(url)).pipe(Effect.ignore, Effect.as(Component.noop)),
)

const isEditingOf = (model: Model): boolean => model.isEditingName || model.isEditingDirectory

// The Model's next value, with `ChangedEditing` when the handle's `isEditing` changed.
const settle = ($: Context, next: Model, ...events: TaskSummaryPureEvents[]) => {
	const emitted = [...events]
	if (isEditingOf(next) !== isEditingOf($.model)) {
		emitted.push(TaskSummaryPureEvents.ChangedEditing({ isEditing: isEditingOf(next) }))
	}
	return $.set(next).emit(...emitted)
}

const startEditName = ($: Context, base: Model = $.model) =>
	settle($, { ...base, editNameValue: $.props.task.name, isEditingName: true })

const startEditDirectory = ($: Context, base: Model = $.model) =>
	settle($, {
		...base,
		editDirectoryValue: $.props.displayWorkingDirectory || '',
		isEditingDirectory: true,
		focusRequests: base.focusRequests + 1,
	})

const saveName = ($: Context) => {
	const name = $.model.editNameValue.trim()
	const next = { ...$.model, isEditingName: false }
	return name !== '' && name !== $.props.task.name
		? settle($, next, TaskSummaryPureEvents.RequestedSaveName({ name }))
		: settle($, next)
}

const cancelEditName = ($: Context) => settle($, { ...$.model, isEditingName: false, editNameValue: '' })

const saveDirectory = ($: Context) => {
	const directory = $.model.editDirectoryValue.trim()
	const next = { ...$.model, isEditingDirectory: false }
	return directory !== '' && directory !== $.props.displayWorkingDirectory
		? settle($, next, TaskSummaryPureEvents.RequestedSaveDirectory({ directory }))
		: settle($, next)
}

const cancelEditDirectory = ($: Context) => settle($, { ...$.model, isEditingDirectory: false, editDirectoryValue: '' })

const takeCommand = ($: Context, id: number, action: (typeof TaskSummaryCommand.Type)['action']) => {
	const model = { ...$.model, handledCommandId: id }
	switch (action) {
		case 'startEditName':
			return startEditName($, model)
		case 'startEditDirectory':
			return startEditDirectory($, model)
		case 'focusDirectoryInput':
			return $.set($.model.isEditingDirectory ? { ...model, focusRequests: model.focusRequests + 1 } : model)
	}
}

const ticketButton = <Msg>(h: Html.H<Msg>, task: TaskSummaryTask, onClick: (url: string) => Msg) =>
	task.ticket_url
		? Button(h, { variant: 'outline', size: 'sm', class: 'h-5 px-1.5 text-[10px] font-mono' })
				.on('click', () => onClick(task.ticket_url ?? ''))
				.children(task.ticket_id)
		: Button(h, {
				variant: 'outline',
				size: 'sm',
				class: 'h-5 px-1.5 text-[10px] font-mono pointer-events-none',
			}).children(task.ticket_id)

// The task summary: name and directory editing, sharing and Slack menus, owner and collaborators, workspace root and the
// action buttons. Draw it as `TaskSummaryPure(h, { props, onEmit })`; `props.permissionsDialog` (given by the connected summary
// for the owner) draws the permissions dialog last in the root. `TaskSummaryHandle` is the `command` prop and the
// `ChangedEditing` event. Give a `key` when more than one is drawn in a view.
export const TaskSummaryPure = Html.component({
	name: 'TaskSummaryPure',
	props: TaskSummaryPureProps,
	model: TaskSummaryPureModel,
	message: TaskSummaryPureMessage,
	events: TaskSummaryPureEvents,
}).make({
	init: ($) => ({
		isEditingName: false,
		editNameValue: '',
		isEditingDirectory: false,
		editDirectoryValue: '',
		isHoveringOpenDir: false,
		focusRequests: 0,
		handledCommandId: $.props.command?.id ?? null,
	}),
	update: {
		ClickedRenameTask: ($) => startEditName($),
		UpdatedNameInput: ($, { value }) => $.evolve({ editNameValue: value }),
		PressedNameInputKey: ($, { key }) => (key === 'Enter' ? saveName($) : cancelEditName($)),
		ClickedSaveName: ($) => saveName($),
		ClickedCancelEditName: ($) => cancelEditName($),
		ClickedEditDirectory: ($) => startEditDirectory($),
		UpdatedDirectoryInput: ($, { value }) => $.evolve({ editDirectoryValue: value }),
		ConfirmedDirectoryInput: ($) => saveDirectory($),
		ClickedSaveDirectory: ($) => saveDirectory($),
		ClickedCancelEditDirectory: ($) => cancelEditDirectory($),
		EscapedDirectoryEditor: ($) => cancelEditDirectory($),
		EnteredOpenDirectory: ($) => $.evolve({ isHoveringOpenDir: true }),
		LeftOpenDirectory: ($) => $.evolve({ isHoveringOpenDir: false }),
		ReceivedCommand: ($, { id, action }) => takeCommand($, id, action),
		ClickedTicket: ($, { url }) => $.evolve({}).run(OpenTicketUrl.make({ url })),
		PickedShareMenuItem: ($, { value }) => {
			if (value === SHARE_COPY_LINK) {
				return $.evolve({}).run(CopyTaskDeepLink.make({ taskId: $.props.task.id }))
			}
			return value === SHARE_MANAGE_PERMISSIONS
				? $.emit(TaskSummaryPureEvents.RequestedOpenPermissions())
				: $.model
		},
		PickedSlackMenuItem: ($, { value }) =>
			value === SLACK_TOGGLE ? $.emit(TaskSummaryPureEvents.RequestedToggleSlackNotifications()) : $.model,
		ClickedOwner: ($) => $.emit(TaskSummaryPureEvents.RequestedOpenOwnerReassignment()),
		ClickedWorkspaceRoot: ($) => $.emit(TaskSummaryPureEvents.RequestedWorkspaceFocus()),
		ClickedViewWorkspace: ($) => $.emit(TaskSummaryPureEvents.RequestedWorkspaceFocus()),
		ClickedCopyDirectory: ($) => $.emit(TaskSummaryPureEvents.RequestedCopyDirectory()),
		ClickedOpenDirectory: ($) => $.emit(TaskSummaryPureEvents.RequestedOpenDirectory()),
		ClickedToggleTerminal: ($) => $.emit(TaskSummaryPureEvents.RequestedToggleTerminal()),
		ClickedCreateSession: ($) => $.emit(TaskSummaryPureEvents.RequestedCreateSession()),
		ClickedProceedToNextStep: ($) => $.emit(TaskSummaryPureEvents.RequestedProceedToNextStep()),
		RequestedClosePermissionsDialog: ($) => $.emit(TaskSummaryPureEvents.RequestedClosePermissions()),
	},
	subscriptions: ({ props, model }) => [
		props.command !== undefined &&
			props.command.id !== model.handledCommandId &&
			Subscription.make('command', [props.command.id, props.command.action], ([id, action]) =>
				Stream.make(TaskSummaryPureMessage.ReceivedCommand({ id, action })),
			),
	],
	view: (h, model) => {
		const {
			task,
			workspaceView,
			recentDirectories,
			class: className,
			nextStepType,
			nextStepLabelOverride,
			nextStepVariant,
			hideActionsAndArtifacts,
			workspaceSetupStatus,
			isSharedWithOrg,
			isOwner,
			showSlackNotificationControl,
			slackNotificationsMuted,
			isEditHidden,
			isCreateSessionHidden,
			ownerDisplayName,
			ownerInitials,
			ownerProfilePictureUrl,
			participantMembers,
			canReassignOwner,
			displayWorkingDirectory,
			canToggleTerminal,
			isTerminalOpen,
			permissionsDialog,
		} = h.props

		const effectiveWorkingDirectory = displayWorkingDirectory

		// Multi-repo workspace: show the workspace root above the primary repo directory; clicking it focuses the Workspace sidebar tab.
		const effectiveWorkspaceView =
			workspaceView ??
			deriveWorkspaceView({
				workspaceSpec: task.workspace_spec,
				legacyWorkspaceState: task.workspace_state,
			})
		const multiRepoWorkspaceView =
			effectiveWorkspaceView !== null && effectiveWorkspaceView.repos.length > 1 ? effectiveWorkspaceView : null
		const workspaceRootDisplay = multiRepoWorkspaceView
			? multiRepoWorkspaceView.workspaceBaseDirectory.endsWith('/')
				? multiRepoWorkspaceView.workspaceBaseDirectory
				: `${multiRepoWorkspaceView.workspaceBaseDirectory}/`
			: null

		const iconButtonClass = 'h-6 w-6'
		const accentIconClass = 'h-3.5 w-3.5 text-accent hover:text-accent/80 transition-colors'

		// A ghost icon button with a tooltip (Radix `<Tooltip><TooltipTrigger asChild><Button/></TooltipTrigger>...`).
		const iconTooltip = (input: {
			readonly key: string
			readonly ariaLabel: string
			readonly onClick: Message
			readonly icon: Content<Message>
			readonly content: ReadonlyArray<Content<Message> | string>
			readonly hover?: { readonly enter: Message; readonly leave: Message } | undefined
		}): Content<Message> =>
			Tooltip(h, {
				key: input.key,
				props: {},
				view: (tooltip) => {
					const button = Button(h, { variant: 'ghost', size: 'icon', class: iconButtonClass })
						.on('click', input.onClick)
						.attr('aria-label', input.ariaLabel)
					return TooltipTrigger(
						tooltip,
						input.hover === undefined
							? button
							: button.on('mouseenter', input.hover.enter).on('mouseleave', input.hover.leave),
					).children(input.icon, TooltipContent(h, tooltip, { children: input.content }))
				},
			})

		const shortcutLine = (text: string, shortcut: string): Content<Message> =>
			h.span.class('flex items-center gap-1.5').children(text, KeyboardShortcut(h).children(shortcut))

		// ----- Task name row -------------------------------------------------
		const badges = [
			task.workflow_type &&
				Badge(h, { variant: 'outline', class: 'text-[10px] py-0 px-1.5 leading-4' })
					.key('workflow')
					.children(workflowTypeLabel(task.workflow_type)),
			isSharedWithOrg &&
				Badge(h, { variant: 'outline', class: 'text-[10px] py-0 px-1.5 leading-4' })
					.key('shared')
					.style({
						borderColor: 'color-mix(in srgb, var(--terminal-accent) 50%, transparent)',
						backgroundColor: 'color-mix(in srgb, var(--terminal-accent) 10%, transparent)',
						color: 'var(--terminal-accent)',
					})
					.children('SHARED WITH ORG'),
			!isOwner &&
				isEditHidden &&
				Badge(h, { variant: 'outline', class: 'text-[10px] py-0 px-1.5 leading-4' })
					.key('read-only')
					.children('READ-ONLY'),
			task.ticket_id &&
				ticketButton(h, task, (url) => TaskSummaryPureMessage.ClickedTicket({ url })).key('ticket'),
		]

		const shareItems: Array<{ value: string; label: string }> = []
		if (isSharedWithOrg) {
			shareItems.push({ value: SHARE_COPY_LINK, label: 'Copy task deep link' })
		}
		if (isOwner) {
			shareItems.push({ value: SHARE_MANAGE_PERMISSIONS, label: 'Manage Permissions' })
		}
		const slackToggleLabel = slackNotificationsMuted
			? 'Turn Slack artifact notifications on'
			: 'Turn Slack artifact notifications off'

		const nameDisplayRow = (shareMenu: DropdownMenuParts, slackMenu: DropdownMenuParts): Content<Message> =>
			h.div.class('flex items-center gap-2 text-sm font-mono min-w-0').children(
				Tooltip(h, {
					key: 'name',
					props: {},
					view: (tooltip) =>
						TooltipSpanTrigger(tooltip, h.span.class('truncate')).children(
							task.name,
							TooltipContent(h, tooltip, { class: 'max-w-[600px]', children: [task.name] }),
						),
				}),
				!isEditHidden &&
					iconTooltip({
						key: 'rename',
						ariaLabel: 'Rename task',
						onClick: TaskSummaryPureMessage.ClickedRenameTask(),
						icon: Icon(h, 'Pencil', Pencil, { class: accentIconClass }),
						content: [shortcutLine('Rename ', '⇧+R')],
					}),
				// Task actions menu - always show for copy link, share/unshare only for owners
				DropdownMenuContent(h, shareMenu, {
					children: [
						isSharedWithOrg &&
							DropdownMenuItem(h, shareMenu, {
								value: SHARE_COPY_LINK,
								class: 'group cursor-pointer',
								children: [
									Icon(h, 'Link', Link, {
										class: 'h-4 w-4 mr-2 group-hover:text-background group-focus:text-accent-foreground',
									}),
									h.span.class('group-hover:text-background').children('Copy task deep link'),
								],
							}).key('copy-link'),
						isOwner && isSharedWithOrg && DropdownMenuSeparator(h, shareMenu).key('separator'),
						isOwner &&
							DropdownMenuItem(h, shareMenu, {
								value: SHARE_MANAGE_PERMISSIONS,
								children: ['Manage Permissions'],
							}).key('manage-permissions'),
					],
				}),
				DropdownMenuTrigger(
					shareMenu,
					Button(h, { variant: 'ghost', size: 'icon', class: iconButtonClass }).attr(
						'aria-label',
						'Task actions',
					),
				).children(Icon(h, 'Share', Share, { class: accentIconClass })),
				showSlackNotificationControl &&
					DropdownMenuContent(h, slackMenu, {
						class: 'w-auto',
						children: [
							DropdownMenuItem(h, slackMenu, {
								value: SLACK_TOGGLE,
								class: 'whitespace-nowrap',
								children: [slackToggleLabel],
							}),
						],
					}),
				showSlackNotificationControl &&
					Tooltip(h, {
						key: 'slack',
						props: {},
						view: (tooltip) =>
							TooltipTrigger(
								tooltip,
								DropdownMenuTrigger(
									slackMenu,
									Button(h, { variant: 'ghost', size: 'icon', class: iconButtonClass }).attr(
										'aria-label',
										'Slack notifications',
									),
								),
							).children(
								slackNotificationsMuted
									? Icon(h, 'BellOff', BellOff, {
											class: 'h-3.5 w-3.5 text-muted-foreground hover:text-accent transition-colors',
										})
									: Icon(h, 'Bell', Bell, { class: accentIconClass }),
								TooltipContent(h, tooltip, { children: ['Notifications'] }),
							),
					}),
			)

		const nameEditRow: Content<Message> = h.div.class('flex items-center gap-2').children(
			Input(h, { class: 'text-sm font-mono' })
				.key('name-input')
				.value(model.editNameValue)
				.style(editorWidthStyle(model.editNameValue))
				.on('input', ({ value }) => TaskSummaryPureMessage.UpdatedNameInput({ value }))
				.on('keydown', ({ key }) =>
					key === 'Enter' || key === 'Escape'
						? TaskSummaryPureMessage.PressedNameInputKey({ key })
						: undefined,
				)
				.onMount(FocusNameInput()),
			Button(h, { size: 'icon', variant: 'ghost' })
				.attr('aria-label', 'Save name')
				.on('click', TaskSummaryPureMessage.ClickedSaveName())
				.children(Icon(h, 'Check', Check, { class: 'h-4 w-4' })),
			Button(h, { size: 'icon', variant: 'ghost' })
				.attr('aria-label', 'Cancel editing name')
				.on('click', TaskSummaryPureMessage.ClickedCancelEditName())
				.children(Icon(h, 'X', X, { class: 'h-4 w-4' })),
		)

		const taskName: Content<Message> = h.div.children(
			h.div
				.class('flex items-center gap-2 mb-1')
				.children(
					h.label
						.class('text-xs font-medium text-muted-foreground uppercase tracking-wider leading-4')
						.children('Task Name'),
					badges,
				),
			model.isEditingName
				? nameEditRow
				: DropdownMenu(h, {
						key: 'share',
						props: { items: shareItems, align: 'start' },
						onEmit: {
							RequestedOpen: () => undefined,
							RequestedClose: () => undefined,
							Picked: ({ value }) => TaskSummaryPureMessage.PickedShareMenuItem({ value }),
						},
						view: (shareMenu) =>
							DropdownMenu(h, {
								key: 'slack',
								props: {
									items: [{ value: SLACK_TOGGLE, label: slackToggleLabel }],
									align: 'start',
								},
								onEmit: {
									RequestedOpen: () => undefined,
									RequestedClose: () => undefined,
									Picked: ({ value }) => TaskSummaryPureMessage.PickedSlackMenuItem({ value }),
								},
								view: (slackMenu) => nameDisplayRow(shareMenu, slackMenu),
							}),
					}),
		)

		// ----- Owner and collaborators ----------------------------------------
		const ownerBlock =
			ownerDisplayName &&
			h.div.key('owner').children(
				h.label
					.class('text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1 block')
					.children('Owner'),
				h.button
					.attrs({
						type: 'button',
						'aria-label': canReassignOwner ? `Reassign owner ${ownerDisplayName}` : undefined,
					})
					.class(
						cn(
							'flex items-center gap-2 text-sm font-mono text-muted-foreground',
							canReassignOwner && 'cursor-pointer transition-colors hover:text-accent',
						),
					)
					.disabled(!canReassignOwner)
					.on('click', TaskSummaryPureMessage.ClickedOwner())
					.children(
						Avatar(h, {
							key: 'owner',
							props: { src: ownerProfilePictureUrl ?? '' },
							view: (avatar) =>
								AvatarRoot(h, avatar, { class: 'h-5 w-5 shrink-0' }).children(
									AvatarImage(h, avatar, { alt: ownerDisplayName }),
									AvatarFallback(h, avatar, { class: 'text-[10px]' })?.children(ownerInitials),
								),
						}),
						h.span.children(ownerDisplayName),
						canReassignOwner && Icon(h, 'Pencil', Pencil, { class: 'h-3.5 w-3.5 text-accent' }),
					),
			)

		const collaboratorsBlock =
			participantMembers.length > 0 &&
			h.div.key('collaborators').children(
				h.label
					.class('text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1 block')
					.children('Collaborators'),
				h.div.class('flex items-center gap-2 text-sm text-muted-foreground').children(
					Icon(h, 'Users', Users, { class: 'h-4 w-4 shrink-0' }),
					h.div
						.class('flex -space-x-2')
						.attr('aria-label', 'Collaborators')
						.children(
							participantMembers.map((member) => {
								const display = getOrgMemberDisplay(member)
								return Tooltip(h, {
									key: member.id,
									props: {},
									view: (tooltip) =>
										Avatar(h, {
											key: member.id,
											props: { src: member.profilePictureUrl ?? '' },
											view: (avatar) =>
												TooltipSpanTrigger(
													tooltip,
													AvatarRoot(h, avatar, { class: 'h-6 w-6 ring-2 ring-background' }),
												).children(
													AvatarImage(h, avatar, { alt: display.displayName }),
													AvatarFallback(h, avatar, { class: 'text-[9px]' })?.children(
														display.initials,
													),
													TooltipContent(h, tooltip, { children: [display.displayName] }),
												),
										}),
								})
							}),
						),
				),
			)

		// ----- Workspace root --------------------------------------------------
		const workspaceRoot =
			multiRepoWorkspaceView &&
			h.div.children(
				h.div
					.class(
						'mb-1 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted-foreground',
					)
					.children(
						h.span.children(`Workspace Root · ${multiRepoWorkspaceView.repos.length} repos`),
						workspaceSetupStatus &&
							h.span
								.class(STATUS_CLASSES[workspaceSetupStatus])
								.children(h.span.class('size-1.5 bg-current'), STATUS_LABELS[workspaceSetupStatus]),
					),
				Tooltip(h, {
					key: 'workspace-root',
					props: {},
					view: (tooltip) =>
						TooltipTrigger(
							tooltip,
							h.button
								.attr('type', 'button')
								.attr('aria-label', 'View workspace repos')
								.class(
									'flex max-w-full min-w-0 cursor-pointer items-center gap-2 text-sm font-mono text-muted-foreground transition-colors hover:text-[var(--terminal-accent)]',
								)
								.on('click', TaskSummaryPureMessage.ClickedWorkspaceRoot()),
						).children(
							Icon(h, 'Folder', Folder, { class: 'h-4 w-4 shrink-0' }),
							h.span.class('truncate').children(workspaceRootDisplay),
							TooltipContent(h, tooltip, { children: ['View workspace repos'] }),
						),
				}),
			)

		// ----- Default working directory ---------------------------------------
		const directoryEditRow: Content<Message> = h.div
			.class('flex items-center gap-2')
			.onMount(
				WatchDirectoryEditor({ focusRequests: model.focusRequests }).pipe(
					Mount.map(() => TaskSummaryPureMessage.EscapedDirectoryEditor()),
				),
			)
			.children(
				DirectorySearchInputWithFilesystem(h, {
					key: 'directory',
					props: {
						value: model.editDirectoryValue,
						recentDirectories,
						placeholder: '/path/to/directory',
						class: 'w-full font-mono text-sm',
						style: editorWidthStyle(model.editDirectoryValue),
						canConfirm: true,
					},
					onEmit: {
						RequestedValue: ({ value }) => TaskSummaryPureMessage.UpdatedDirectoryInput({ value }),
						Confirmed: () => TaskSummaryPureMessage.ConfirmedDirectoryInput(),
						Validated: () => undefined,
					},
				}),
				Button(h, { size: 'icon', variant: 'ghost' })
					.attr('aria-label', 'Save directory')
					.on('click', TaskSummaryPureMessage.ClickedSaveDirectory())
					.children(Icon(h, 'Check', Check, { class: 'h-4 w-4' })),
				Button(h, { size: 'icon', variant: 'ghost' })
					.attr('aria-label', 'Cancel editing directory')
					.on('click', TaskSummaryPureMessage.ClickedCancelEditDirectory())
					.children(Icon(h, 'X', X, { class: 'h-4 w-4' })),
			)

		const directoryDisplayRow: Content<Message> = h.div
			.class('flex items-center gap-2 text-sm font-mono text-muted-foreground')
			.children(
				Icon(h, 'FolderOpen', FolderOpen, { class: 'h-4 w-4' }),
				h.span.children(effectiveWorkingDirectory || 'Not set'),
				// Edit directory button
				iconTooltip({
					key: 'edit-directory',
					ariaLabel: 'Edit directory',
					onClick: TaskSummaryPureMessage.ClickedEditDirectory(),
					icon: Icon(h, 'Pencil', Pencil, { class: accentIconClass }),
					content: [shortcutLine('Edit directory ', '⇧+D')],
				}),
				effectiveWorkingDirectory &&
					iconTooltip({
						key: 'copy-directory',
						ariaLabel: 'Copy directory',
						onClick: TaskSummaryPureMessage.ClickedCopyDirectory(),
						icon: Icon(h, 'Copy', Copy, { class: accentIconClass }),
						content: ['Copy directory'],
					}),
				effectiveWorkingDirectory &&
					iconTooltip({
						key: 'open-directory',
						ariaLabel: 'Open in editor',
						onClick: TaskSummaryPureMessage.ClickedOpenDirectory(),
						hover: {
							enter: TaskSummaryPureMessage.EnteredOpenDirectory(),
							leave: TaskSummaryPureMessage.LeftOpenDirectory(),
						},
						icon: model.isHoveringOpenDir
							? Icon(h, 'FolderOpen', FolderOpen, { class: accentIconClass })
							: Icon(h, 'Folder', Folder, { class: accentIconClass }),
						content: [shortcutLine('Open in editor ', '⌘+⇧+O')],
					}),
				// Terminal toggle button
				effectiveWorkingDirectory &&
					canToggleTerminal &&
					iconTooltip({
						key: 'toggle-terminal',
						ariaLabel: 'Toggle terminal',
						onClick: TaskSummaryPureMessage.ClickedToggleTerminal(),
						icon: Icon(h, 'SquareTerminal', SquareTerminal, { class: accentIconClass }),
						content: [
							h.span
								.class('flex items-center gap-1.5')
								.children(
									`${isTerminalOpen ? 'Close' : 'Open'} terminal `,
									KeyboardShortcut(h).children('⌘+J'),
								),
						],
					}),
			)

		const directorySection =
			!isEditHidden &&
			h.div.children(
				h.div
					.class('text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1')
					.children('Default Directory'),
				model.isEditingDirectory ? directoryEditRow : directoryDisplayRow,
			)

		// ----- Action buttons ----------------------------------------------------
		const actionButtons =
			!hideActionsAndArtifacts &&
			h.div.class('flex flex-wrap gap-3').children(
				!isCreateSessionHidden &&
					Button(h)
						.key('create-session')
						.on('click', TaskSummaryPureMessage.ClickedCreateSession())
						.children(
							'Create Session',
							h.kbd.class('ml-2 px-1.5 py-0.5 text-xs font-mono border rounded bg-muted').children('C'),
						),
				workspaceSetupStatus &&
					multiRepoWorkspaceView &&
					Button(h, { variant: 'secondary' })
						.key('view-workspace')
						.on('click', TaskSummaryPureMessage.ClickedViewWorkspace())
						.children('View Workspace', Icon(h, 'ArrowRight', ArrowRight, { class: 'ml-1 h-4 w-4' })),
				!isCreateSessionHidden &&
					nextStepType &&
					Button(h, { variant: nextStepVariant ?? 'loud-success-cta' })
						.key('next-step')
						.on('click', TaskSummaryPureMessage.ClickedProceedToNextStep())
						.children(
							nextStepLabelOverride ?? getNextStepButtonLabel(nextStepType),
							Icon(h, 'ArrowRight', ArrowRight, { class: 'h-4 w-4 ml-1' }),
							KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('⌘+Shift+Enter'),
						),
			)

		return h.div.class(cn('flex gap-6 min-w-0 font-mono', className)).children(
			// Left column: Task info + artifacts + buttons
			h.div.class('flex flex-col gap-4 min-w-0 w-full').children(
				taskName,
				// Ownership and collaboration use separate identities.
				h.div.class('flex flex-wrap items-start gap-x-8 gap-y-4').children(ownerBlock, collaboratorsBlock),
				workspaceRoot,
				directorySection,
				actionButtons,
			),
			permissionsDialog &&
				PermissionsDialog(h, {
					props: { taskId: task.id, isOpen: permissionsDialog.isOpen },
					onEmit: { RequestedClose: () => TaskSummaryPureMessage.RequestedClosePermissionsDialog() },
				}),
		)
	},
})

// =============================================================================
// Connected component
// =============================================================================

export const TaskSummaryProps = Schema.Struct({
	task: opaque<TaskSummaryTask>(),
	hostId: Schema.NullOr(Schema.String),
	nextStepType: Schema.NullOr(Schema.String),
	nextStepLabelOverride: Schema.optional(Schema.String),
	nextStepVariant: Schema.optional(Schema.Literals(['loud-success-cta', 'outline'])),
	hideActionsAndArtifacts: Schema.Boolean,
	workspaceSetupStatus: Schema.optional(WorkspaceSetupStatus),
	class: Schema.optional(Schema.String),
	// The React `onToggleTerminal` being given.
	canToggleTerminal: Schema.Boolean,
	isTerminalOpen: Schema.Boolean,
	// Resource owner user ID of the task - needed to determine if current user is owner.
	resourceOwnerUserId: Schema.String,
	isEditHidden: Schema.Boolean,
	isCreateSessionHidden: Schema.Boolean,
	ownerDisplayName: Schema.optional(Schema.String),
	ownerInitials: Schema.optional(Schema.String),
	ownerProfilePictureUrl: Schema.optional(Schema.String),
	participantMembers: Schema.Array(opaque<OrgMember>()),
	// The React `onOpenOwnerReassignment` being given.
	canReassignOwner: Schema.Boolean,
	command: Schema.optional(TaskSummaryCommand),
})
type TaskSummaryProps = typeof TaskSummaryProps.Type

export const TaskSummaryEvents = UiSchema.TaggedEnum({
	RequestedCreateSession: {},
	RequestedProceedToNextStep: {},
	RequestedWorkspaceFocus: {},
	RequestedToggleTerminal: {},
	RequestedOpenOwnerReassignment: {},
	ChangedEditing: { isEditing: Schema.Boolean },
})
type TaskSummaryEvents = typeof TaskSummaryEvents.Type

const TaskSummaryMessage = UiSchema.TaggedEnum({
	ChangedCurrentUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedDefaultDirectory: { directory: Schema.String },
	ChangedOrgAcls: { count: Schema.Number },
	ChangedUserSettings: { row: opaque<TaskUserSettingsRow | undefined>() },
	ChangedRecentDirectories: { directories: Schema.Array(Schema.String) },
	ChangedWorkspaceSetupState: { state: opaque<TaskWorkspaceSetupState | undefined>() },
	ChangedSlackConnected: { connected: Schema.Boolean },
	RequestedOpenPermissionsDialog: {},
	RequestedClosePermissionsDialog: {},
	RequestedSaveTaskName: { name: Schema.String },
	RequestedSaveDefaultDirectory: { directory: Schema.String },
	RequestedCopyDirectory: {},
	RequestedOpenDirectory: {},
	RequestedToggleSlackNotifications: {},
	RequestedCreateSession: {},
	RequestedProceedToNextStep: {},
	RequestedWorkspaceFocus: {},
	RequestedToggleTerminal: {},
	RequestedOpenOwnerReassignment: {},
	ChangedEditing: { isEditing: Schema.Boolean },
})

const TaskSummaryModel = Schema.Struct({
	userId: Schema.NullOr(Schema.String),
	defaultDirectory: Schema.String,
	orgAclCount: Schema.Number,
	userSettings: opaque<TaskUserSettingsRow | undefined>(),
	recentDirectories: Schema.Array(Schema.String),
	workspaceSetupState: opaque<TaskWorkspaceSetupState | undefined>(),
	slackConnected: Schema.Boolean,
	permissionsDialogOpen: Schema.Boolean,
})
type ConnectedModel = typeof TaskSummaryModel.Type

const isOwnerOf = (props: TaskSummaryProps, model: ConnectedModel): boolean =>
	props.resourceOwnerUserId === model.userId

const settingsOf = (props: TaskSummaryProps, model: ConnectedModel) =>
	taskSettingsOf(props.task, model.userId ?? undefined, model.userSettings)

// What `useTaskSettings`' actions need, read from the bridges when the user acts.
const settingsActions = (
	task: TaskSummaryTask,
	userId: string | null,
	userSettings: TaskUserSettingsRow | undefined,
) => {
	const sync = readBridge(SyncBridge)
	if (sync === null) {
		throw new Error('useSync must be used within a SyncProvider')
	}
	return taskSettingsActionsOf({
		task,
		userId: userId ?? undefined,
		userSettings,
		taskUserSettingsCollection: sync.taskUserSettingsCollection,
		tasksCollection: sync.tasksCollection,
		api: { tasks: readApi().client.tasks },
	})
}

const taskActions = () => {
	const sync = readBridge(SyncBridge)
	const internal = readBridge(SyncInternalBridge)
	if (sync === null || internal === null) {
		throw new Error('useSync must be used within a SyncProvider')
	}
	return buildTaskActions(sync, internal, readApi().client)
}

const SaveTaskName = Command.make(
	'app/task-summary/SaveTaskName',
	{ args: { taskId: Schema.String, name: Schema.String } },
	({ taskId, name }) =>
		Effect.tryPromise(() => taskActions().updateTaskName({ taskId, name }).isPersisted.promise).pipe(
			Effect.matchEffect({
				onSuccess: () => Effect.void,
				onFailure: (error) =>
					Effect.sync(() => {
						toast.error('Failed to update task name')
						captureException(error.cause, { extra: { action: 'updateTaskName', taskId } })
					}),
			}),
			Effect.as(Component.noop),
		),
)

const SaveDefaultDirectory = Command.make(
	'app/task-summary/SaveDefaultDirectory',
	{
		args: {
			task: opaque<TaskSummaryTask>(),
			userId: Schema.NullOr(Schema.String),
			userSettings: opaque<TaskUserSettingsRow | undefined>(),
			directory: Schema.String,
		},
	},
	({ task, userId, userSettings, directory }) =>
		Effect.tryPromise(
			() =>
				settingsActions(task, userId, userSettings).updateDefaultWorkingDirectory({
					taskId: task.id,
					defaultWorkingDirectory: directory,
				}).isPersisted.promise,
		).pipe(
			Effect.matchEffect({
				onSuccess: () => Effect.void,
				onFailure: (error) =>
					Effect.sync(() => {
						toast.error('Failed to update default working directory')
						captureException(error.cause, {
							extra: { action: 'updateTaskDefaultWorkingDirectory', taskId: task.id },
						})
					}),
			}),
			Effect.as(Component.noop),
		),
)

const ToggleSlackNotifications = Command.make(
	'app/task-summary/ToggleSlackNotifications',
	{
		args: {
			task: opaque<TaskSummaryTask>(),
			userId: Schema.NullOr(Schema.String),
			userSettings: opaque<TaskUserSettingsRow | undefined>(),
			muted: Schema.Boolean,
		},
	},
	({ task, userId, userSettings, muted }) =>
		Effect.tryPromise(
			() =>
				settingsActions(task, userId, userSettings).updateSlackNotificationsMuted({
					taskId: task.id,
					slackNotificationsMuted: muted,
				}).isPersisted.promise,
		).pipe(
			Effect.matchEffect({
				onSuccess: () => Effect.void,
				onFailure: (error) =>
					Effect.sync(() => {
						toast.error('Failed to update Slack notifications')
						captureException(error.cause, {
							extra: { action: 'updateSlackNotificationsMuted', taskId: task.id },
						})
					}),
			}),
			Effect.as(Component.noop),
		),
)

// `useCopyToClipboard`: the clipboard API, or a hidden textarea when it is missing or rejects.
const oldSchoolCopy = (text: string) => {
	const tempTextArea = document.createElement('textarea')
	tempTextArea.value = text
	document.body.appendChild(tempTextArea)
	tempTextArea.select()
	document.execCommand('copy')
	document.body.removeChild(tempTextArea)
}

const CopyDirectory = Command.make(
	'app/task-summary/CopyDirectory',
	{ args: { directory: Schema.String } },
	({ directory }) =>
		Effect.tryPromise(() => {
			if (navigator.clipboard?.writeText === undefined) {
				return Promise.reject(new Error('writeText not supported'))
			}
			return navigator.clipboard.writeText(directory)
		}).pipe(
			Effect.catchCause(() => Effect.sync(() => oldSchoolCopy(directory))),
			Effect.andThen(Effect.sync(() => toast.success('Copied to clipboard'))),
			Effect.as(Component.noop),
		),
)

const errorMessageOf = (error: unknown): string => {
	if (typeof error === 'string') {
		return error
	}
	return error instanceof Error ? error.message : 'Unknown error'
}

// Open directory in user's default editor.
const OpenDirectory = Command.make(
	'app/task-summary/OpenDirectory',
	{ args: { directory: Schema.String } },
	({ directory }) =>
		Effect.sync(() => useSettingsStore.getState().defaultEditor).pipe(
			Effect.flatMap((editor) =>
				Effect.tryPromise(() =>
					openInEditor({ path: directory, editor: editor === 'system' ? null : editor }),
				).pipe(
					Effect.matchEffect({
						onSuccess: () =>
							Effect.sync(() => {
								toast.success('Opened in editor', {
									description: `Opening ${directory} in ${editor === 'system' ? 'default application' : editor}`,
								})
							}),
						onFailure: (error) =>
							Effect.sync(() => {
								const message = errorMessageOf(error.cause)
								if (message.includes('does not exist')) {
									toast.error('Directory not found', {
										description: 'The default working directory no longer exists',
									})
								} else if (message.includes('is not installed')) {
									toast.error('Editor not found', {
										description: `${editor} does not appear to be installed. Check Settings.`,
									})
								} else {
									toast.error('Failed to open directory', { description: message })
								}
							}),
					}),
				),
			),
			Effect.as(Component.noop),
		),
)

// The connected summary: reads the sync collections, the Slack status and the user's settings, and draws `TaskSummaryPure`
// with the permissions dialog for the owner (React drew it beside the summary). Draw it as `TaskSummary(h, { props, onEmit })`.
// `TaskSummaryHandle` is the `command` prop and the `ChangedEditing` event, as for `TaskSummaryPure`.
export const TaskSummary = Html.component({
	name: 'TaskSummary',
	props: TaskSummaryProps,
	model: TaskSummaryModel,
	message: TaskSummaryMessage,
	events: TaskSummaryEvents,
}).make({
	init: () => ({
		userId: null,
		defaultDirectory: useSettingsStore.getState().defaultDirectory,
		orgAclCount: 0,
		userSettings: undefined,
		recentDirectories: [],
		workspaceSetupState: undefined,
		slackConnected: false,
		permissionsDialogOpen: false,
	}),
	update: {
		ChangedCurrentUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedDefaultDirectory: ($, { directory }) => $.evolve({ defaultDirectory: directory }),
		ChangedOrgAcls: ($, { count }) => $.evolve({ orgAclCount: count }),
		ChangedUserSettings: ($, { row }) => $.evolve({ userSettings: row }),
		ChangedRecentDirectories: ($, { directories }) => $.evolve({ recentDirectories: directories }),
		ChangedWorkspaceSetupState: ($, { state }) => $.evolve({ workspaceSetupState: state }),
		ChangedSlackConnected: ($, { connected }) => $.evolve({ slackConnected: connected }),
		RequestedOpenPermissionsDialog: ($) => $.evolve({ permissionsDialogOpen: true }),
		RequestedClosePermissionsDialog: ($) => $.evolve({ permissionsDialogOpen: false }),
		RequestedSaveTaskName: ($, { name }) => $.evolve({}).run(SaveTaskName.make({ taskId: $.props.task.id, name })),
		RequestedSaveDefaultDirectory: ($, { directory }) =>
			$.evolve({}).run(
				SaveDefaultDirectory.make({
					task: $.props.task,
					userId: $.model.userId,
					userSettings: $.model.userSettings,
					directory,
				}),
			),
		RequestedCopyDirectory: ($) => {
			const directory = effectiveDirectoryOf($.props, $.model)
			return directory ? $.evolve({}).run(CopyDirectory.make({ directory })) : $.model
		},
		RequestedOpenDirectory: ($) => {
			const directory = effectiveDirectoryOf($.props, $.model)
			return directory ? $.evolve({}).run(OpenDirectory.make({ directory })) : $.model
		},
		RequestedToggleSlackNotifications: ($) =>
			$.evolve({}).run(
				ToggleSlackNotifications.make({
					task: $.props.task,
					userId: $.model.userId,
					userSettings: $.model.userSettings,
					muted: !settingsOf($.props, $.model).settings.slackNotificationsMuted,
				}),
			),
		RequestedCreateSession: ($) => $.emit(TaskSummaryEvents.RequestedCreateSession()),
		RequestedProceedToNextStep: ($) => $.emit(TaskSummaryEvents.RequestedProceedToNextStep()),
		RequestedWorkspaceFocus: ($) => $.emit(TaskSummaryEvents.RequestedWorkspaceFocus()),
		RequestedToggleTerminal: ($) => $.emit(TaskSummaryEvents.RequestedToggleTerminal()),
		RequestedOpenOwnerReassignment: ($) => $.emit(TaskSummaryEvents.RequestedOpenOwnerReassignment()),
		ChangedEditing: ($, { isEditing }) => $.emit(TaskSummaryEvents.ChangedEditing({ isEditing })),
	},
	subscriptions: ({ props, model }) => [
		Subscription.make('current-user-id', [], () =>
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => auth.user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => TaskSummaryMessage.ChangedCurrentUserId({ userId })),
			),
		),
		Subscription.make(
			'default-directory',
			zustandStream(useSettingsStore, (state) => state.defaultDirectory).pipe(
				Stream.map((directory) => TaskSummaryMessage.ChangedDefaultDirectory({ directory })),
			),
		),
		// Query ACL collection to check if task is shared with org (reactive via Electric sync)
		Subscription.make('org-acls', [props.task.id], ([taskId]) =>
			syncLiveQueryStream((q, { taskOrganizationAclsCollection }) =>
				q.from({ acls: taskOrganizationAclsCollection }).where(({ acls }) => eq(acls.task_id, taskId)),
			).pipe(Stream.map((read) => TaskSummaryMessage.ChangedOrgAcls({ count: read.data?.length ?? 0 }))),
		),
		// Per-user settings: ownership-aware optimistic actions for this task
		Subscription.make('user-settings', [props.task.id, model.userId], ([taskId, userId]) =>
			taskUserSettingsStream(taskId, userId ?? undefined).pipe(
				Stream.map((read) => TaskSummaryMessage.ChangedUserSettings({ row: read.data?.[0] })),
			),
		),
		// Get recent directories for directory input autocomplete
		Subscription.make('recent-directories', [props.hostId, model.userId], ([hostId, userId]) =>
			recentDirectoriesStream(hostId, userId).pipe(
				Stream.map((read) =>
					TaskSummaryMessage.ChangedRecentDirectories({ directories: recentDirectoriesOf(read.data) }),
				),
			),
		),
		Subscription.make('workspace-setup-state', [props.task.id, props.hostId], ([taskId, hostId]) =>
			taskWorkspaceSetupStateStream(taskId, hostId).pipe(
				Stream.map((state) => TaskSummaryMessage.ChangedWorkspaceSetupState({ state })),
			),
		),
		// Slack task-owner notification control: only the owner manages it, and only when the org has Slack connected.
		Subscription.make('slack-status', [isOwnerOf(props, model)], ([isOwner]) =>
			apiQueryStream((api) =>
				api.queryClient.integrations.slack.getStatus.queryOptions({
					input: {},
					enabled: isOwner,
					refetchInterval: 60_000,
					staleTime: 30_000,
				}),
			).pipe(
				Stream.map((result) =>
					TaskSummaryMessage.ChangedSlackConnected({ connected: result.data?.connected ?? false }),
				),
			),
		),
	],
	view: (h, model) => {
		const props = h.props
		const isOwner = isOwnerOf(props, model)
		const settings = settingsOf(props, model)
		const workspaceView = taskWorkspaceViewOf(props.task, model.workspaceSetupState)

		return TaskSummaryPure(h, {
			props: {
				task: props.task,
				workspaceView,
				recentDirectories: model.recentDirectories,
				class: props.class,
				nextStepType: props.nextStepType,
				nextStepLabelOverride: props.nextStepLabelOverride,
				nextStepVariant: props.nextStepVariant,
				hideActionsAndArtifacts: props.hideActionsAndArtifacts,
				workspaceSetupStatus: props.workspaceSetupStatus,
				isSharedWithOrg: model.orgAclCount > 0,
				isOwner,
				showSlackNotificationControl: isOwner && model.slackConnected,
				slackNotificationsMuted: settings.settings.slackNotificationsMuted,
				isEditHidden: props.isEditHidden,
				isCreateSessionHidden: props.isCreateSessionHidden,
				ownerDisplayName: props.ownerDisplayName,
				ownerInitials: props.ownerInitials,
				ownerProfilePictureUrl: props.ownerProfilePictureUrl,
				participantMembers: props.participantMembers,
				canReassignOwner: props.canReassignOwner,
				displayWorkingDirectory: effectiveDirectoryOf(props, model),
				canToggleTerminal: props.canToggleTerminal,
				isTerminalOpen: props.isTerminalOpen,
				command: props.command,
				permissionsDialog: isOwner ? { isOpen: model.permissionsDialogOpen } : undefined,
			},
			onEmit: {
				RequestedSaveName: ({ name }) => TaskSummaryMessage.RequestedSaveTaskName({ name }),
				RequestedSaveDirectory: ({ directory }) =>
					TaskSummaryMessage.RequestedSaveDefaultDirectory({ directory }),
				RequestedOpenPermissions: () => TaskSummaryMessage.RequestedOpenPermissionsDialog(),
				RequestedClosePermissions: () => TaskSummaryMessage.RequestedClosePermissionsDialog(),
				RequestedToggleSlackNotifications: () => TaskSummaryMessage.RequestedToggleSlackNotifications(),
				RequestedCopyDirectory: () => TaskSummaryMessage.RequestedCopyDirectory(),
				RequestedOpenDirectory: () => TaskSummaryMessage.RequestedOpenDirectory(),
				RequestedWorkspaceFocus: () => TaskSummaryMessage.RequestedWorkspaceFocus(),
				RequestedToggleTerminal: () => TaskSummaryMessage.RequestedToggleTerminal(),
				RequestedCreateSession: () => TaskSummaryMessage.RequestedCreateSession(),
				RequestedProceedToNextStep: () => TaskSummaryMessage.RequestedProceedToNextStep(),
				RequestedOpenOwnerReassignment: () => TaskSummaryMessage.RequestedOpenOwnerReassignment(),
				ChangedEditing: ({ isEditing }) => TaskSummaryMessage.ChangedEditing({ isEditing }),
			},
		})
	},
})

// Effective directory shown in the "Default Directory" field. For owners this is the task default; for non-owners it's the
// per-user override (falling back to the user's local default).
function effectiveDirectoryOf(props: TaskSummaryProps, model: ConnectedModel): string | null {
	if (isOwnerOf(props, model)) {
		return props.task.default_working_directory
	}
	return settingsOf(props, model).userWorkingDirectory ?? model.defaultDirectory ?? null
}
