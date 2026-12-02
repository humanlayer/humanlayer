import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Alert, AlertDescription, AlertTitle } from '@humanlayer/ui/components/alert.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { Archive } from 'lucide'

import { OwnerReassignmentDialog } from '@/components/OwnerReassignmentDialog.ui'
import { TaskSummary, TaskSummaryProps } from '@/components/TaskSummary.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import {
	existingSessionForNextStepStream,
	siblingSessionIdOf,
} from '@/hooks/live-queries/useExistingSessionForNextStep.ui'
import { firstOnlineHostIdOf, onlineHostsStream } from '@/hooks/live-queries/useFirstOnlineHostId.ui'
import type { TaskHasNextStepResult } from '@/hooks/live-queries/useTaskHasNextStep.ui'
import { taskHasNextStepStream } from '@/hooks/live-queries/useTaskHasNextStep.ui'
import type { TaskDetailTask } from '@/hooks/task-detail/useTaskDetailData.ui'
import {
	nextStepCutoffMsOf,
	nextStepTargetLabelOf,
	proceedToNextStepEffect,
	taskNextStepHotkeyEnabled,
	taskNextStepHotkeyStream,
	taskNextStepOf,
} from '@/hooks/task-detail/useTaskNextStep.ui'
import { resolveTaskOwnerDisplay } from '@/hooks/task-detail/useTaskOwnerDisplay'
import { keybindingDisplaysStream, readKeybindingDisplays } from '@/hooks/useKeybindingDisplays.ui'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { formatShortcut, type KeybindingDisplays } from '@/hotkeysCatalog'
import { canReassignTaskOwner } from '@/lib/tasks/can-reassign-task-owner'
import { projectTaskSessionCreators } from '@/lib/tasks/project-task-people'
import { isDesktop } from '@/lib/utils'

type HostsRead = Stream.Success<ReturnType<typeof onlineHostsStream>>
type SiblingRead = Stream.Success<ReturnType<typeof existingSessionForNextStepStream>>
type SetupRow = NonNullable<{ readonly error?: unknown; readonly status?: string } | null | undefined>

// The archived-task banner: draw it above the card when `task.archived`; it sits beside the card, not inside it, as in React.
//   TaskArchivedBanner(h, { canEditTask, archiveShortcut: keybindingDisplays.archive, onUnarchive: ClickedUnarchive() })
export const TaskArchivedBanner = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly canEditTask: boolean
		readonly archiveShortcut: KeybindingDisplays['archive']
		readonly onUnarchive: Msg
	},
) =>
	Alert(h, { class: 'shrink-0' }).children(
		Icon(h, 'Archive', Archive, { class: 'h-4 w-4' }),
		AlertTitle(h).children('This task is archived'),
		input.canEditTask &&
			AlertDescription(h).children(
				Button(h, { variant: 'outline', size: 'sm' })
					.on('click', input.onUnarchive)
					.children(
						'Unarchive',
						h.kbd
							.class('ml-2 px-1.5 py-0.5 text-xs font-mono border rounded bg-muted')
							.children(formatShortcut(input.archiveShortcut)),
					),
			),
	)

export const TaskSummaryCardProps = Schema.Struct({
	taskId: Schema.String,
	// `taskDetail.task`: the loaded task.
	task: opaque<TaskDetailTask>(),
	// `data.sessions`, `data.userHostId`, `data.isOwner`, `data.canCreateSession`, `data.canEditTask`.
	sessions: opaque<ReadonlyArray<{ readonly createdByUserId?: string | null }>>(),
	userHostId: Schema.NullOr(Schema.String),
	isOwner: Schema.Boolean,
	canCreateSession: Schema.Boolean,
	canEditTask: Schema.Boolean,
	// `data.workspaceSetup.activeRow`.
	workspaceSetupRow: opaque<SetupRow | null | undefined>(),
	// `sessionsTable.editingSessionId` and `terminal.isTerminalOpen`.
	editingSessionId: Schema.NullOr(Schema.String),
	isTerminalOpen: Schema.Boolean,
	// What `taskSummaryRef` was: the page asks the summary to start an editor or to focus the directory field.
	command: TaskSummaryProps.fields.command,
})

// `taskDetail.sessionsTable.handleCreateSession`, `taskDetail.terminal.handleToggleTerminal` and
// `artifactPanel.handleWorkspaceFocus`; the card never holds them.
export const TaskSummaryCardEvents = UiSchema.TaggedEnum({
	RequestedCreateSession: {},
	RequestedWorkspaceFocus: {},
	RequestedToggleTerminal: {},
	// `taskSummaryRef.current?.isEditing`: the page's Escape reads it.
	ChangedEditing: { isEditing: Schema.Boolean },
})

const TaskSummaryCardMessage = UiSchema.TaggedEnum({
	ChangedAuth: {
		userId: Schema.NullOr(Schema.String),
		role: Schema.NullOr(Schema.String),
		roles: Schema.Array(Schema.String),
	},
	ChangedOrgMembers: { members: opaque<OrgMembersState>() },
	ChangedOnlineHosts: { read: opaque<HostsRead>() },
	ChangedKeybindingDisplays: { displays: opaque<KeybindingDisplays>() },
	ChangedNextStep: { nextStep: opaque<TaskHasNextStepResult>() },
	ChangedSiblings: { read: opaque<SiblingRead>() },
	PressedNextStepHotkey: {},
	RequestedProceedToNextStep: {},
	RequestedOpenOwnerReassignment: {},
	RequestedCloseOwnerReassignment: {},
	RequestedCreateSessionSummary: {},
	RequestedWorkspaceFocusSummary: {},
	RequestedToggleTerminalSummary: {},
	ChangedSummaryEditing: { isEditing: Schema.Boolean },
})

const ProceedToNextStep = Command.make(
	'app/task-detail/ProceedToNextStep',
	{ args: { nextStep: opaque<TaskHasNextStepResult>(), siblingSessionId: Schema.NullOr(Schema.String) } },
	({ nextStep, siblingSessionId }) =>
		proceedToNextStepEffect({ nextStepData: nextStep.nextStepData, siblingSessionId }).pipe(
			Effect.as(Component.noop),
		),
)

const siblingSessionIdOfModel = (nextStep: TaskHasNextStepResult, siblingRead: SiblingRead) =>
	siblingSessionIdOf(siblingRead.data, nextStepTargetLabelOf(nextStep.nextStepData))

const workspaceSetupStatusOf = (row: SetupRow | null | undefined) => {
	if (row?.error) {
		return 'needs_attention' as const
	}
	if (row?.status === 'done') {
		return 'ready' as const
	}
	return row ? ('setting_up' as const) : undefined
}

/**
 * The header area of the task detail page below the archived banner: the task summary card (name, directory, owner,
 * artifacts, next-step action, terminal toggle) and the owner reassignment dialog. Owns the next-step suggestion state and
 * its hotkey. The page draws `TaskArchivedBanner` before it.
 *
 * Draw it as `TaskSummaryCard(h, { props: { taskId, task, sessions, userHostId, isOwner, canCreateSession, canEditTask,
 * workspaceSetupRow, editingSessionId, isTerminalOpen, command }, onEmit: { RequestedCreateSession, RequestedWorkspaceFocus,
 * RequestedToggleTerminal } })`. The owner dialog is drawn at the end of the root, not beside it (React portalled it).
 */
export const TaskSummaryCard = Html.component({
	name: 'TaskSummaryCard',
	props: TaskSummaryCardProps,
	model: Schema.Struct({
		userId: Schema.NullOr(Schema.String),
		role: Schema.NullOr(Schema.String),
		roles: Schema.Array(Schema.String),
		orgMembers: opaque<OrgMembersState>(),
		hosts: opaque<HostsRead>(),
		keybindingDisplays: opaque<KeybindingDisplays>(),
		nextStep: opaque<TaskHasNextStepResult>(),
		siblings: opaque<SiblingRead>(),
		ownerDialogOpen: Schema.Boolean,
	}),
	message: TaskSummaryCardMessage,
	events: TaskSummaryCardEvents,
}).make({
	init: () => ({
		userId: null,
		role: null,
		roles: [],
		orgMembers: { membersMap: new Map(), isLoading: true },
		hosts: noLiveQueryRead(),
		keybindingDisplays: readKeybindingDisplays(),
		nextStep: { hasNextStep: false, sessionId: null, sessionCreatedAt: null, nextStepData: null, isReady: false },
		siblings: noLiveQueryRead(),
		ownerDialogOpen: false,
	}),
	update: {
		ChangedAuth: ($, { userId, role, roles }) => $.evolve({ userId, role, roles }),
		ChangedOrgMembers: ($, { members }) => $.evolve({ orgMembers: members }),
		ChangedOnlineHosts: ($, { read }) => $.evolve({ hosts: read }),
		ChangedKeybindingDisplays: ($, { displays }) => $.evolve({ keybindingDisplays: displays }),
		ChangedNextStep: ($, { nextStep }) => $.evolve({ nextStep }),
		ChangedSiblings: ($, { read }) => $.evolve({ siblings: read }),
		PressedNextStepHotkey: ($) =>
			$.model.nextStep.nextStepData
				? $.evolve({}).run(
						ProceedToNextStep.make({
							nextStep: $.model.nextStep,
							siblingSessionId: siblingSessionIdOfModel($.model.nextStep, $.model.siblings),
						}),
					)
				: $.model,
		RequestedProceedToNextStep: ($) =>
			$.evolve({}).run(
				ProceedToNextStep.make({
					nextStep: $.model.nextStep,
					siblingSessionId: siblingSessionIdOfModel($.model.nextStep, $.model.siblings),
				}),
			),
		RequestedOpenOwnerReassignment: ($) => $.evolve({ ownerDialogOpen: true }),
		RequestedCloseOwnerReassignment: ($) => $.evolve({ ownerDialogOpen: false }),
		RequestedCreateSessionSummary: ($) => $.emit(TaskSummaryCardEvents.RequestedCreateSession()),
		RequestedWorkspaceFocusSummary: ($) => $.emit(TaskSummaryCardEvents.RequestedWorkspaceFocus()),
		RequestedToggleTerminalSummary: ($) => $.emit(TaskSummaryCardEvents.RequestedToggleTerminal()),
		ChangedSummaryEditing: ($, { isEditing }) => $.emit(TaskSummaryCardEvents.ChangedEditing({ isEditing })),
	},
	subscriptions: ({ props, model }) => {
		const targetLabel = nextStepTargetLabelOf(model.nextStep.nextStepData)
		const hotkeyEnabled = taskNextStepHotkeyEnabled({
			canCreateSession: props.canCreateSession,
			nextStepData: model.nextStep.nextStepData,
			editingSessionId: props.editingSessionId,
		})
		return [
			Subscription.make(
				'auth',
				bridgeStream(AuthBridge).pipe(
					Stream.map((auth) =>
						TaskSummaryCardMessage.ChangedAuth({
							userId: auth.user?.id ?? null,
							role: auth.role ?? null,
							roles: auth.roles ?? [],
						}),
					),
				),
			),
			Subscription.make(
				'org-members',
				orgMembersStream().pipe(Stream.map((members) => TaskSummaryCardMessage.ChangedOrgMembers({ members }))),
			),
			Subscription.make('online-hosts', [model.userId], ([userId]) =>
				onlineHostsStream(userId).pipe(
					Stream.map((read) => TaskSummaryCardMessage.ChangedOnlineHosts({ read })),
				),
			),
			Subscription.make(
				'keybinding-displays',
				keybindingDisplaysStream().pipe(
					Stream.map((displays) => TaskSummaryCardMessage.ChangedKeybindingDisplays({ displays })),
				),
			),
			Subscription.make('task-next-step', [props.taskId], ([taskId]) =>
				taskHasNextStepStream(taskId).pipe(
					Stream.map((nextStep) => TaskSummaryCardMessage.ChangedNextStep({ nextStep })),
				),
			),
			Subscription.make(
				'existing-session',
				[
					props.taskId,
					targetLabel,
					nextStepCutoffMsOf(model.nextStep.sessionCreatedAt),
					model.nextStep.sessionId,
				],
				([taskId, label, cutoffMs, excludeSessionId]) =>
					existingSessionForNextStepStream({ taskId, targetLabel: label, cutoffMs, excludeSessionId }).pipe(
						Stream.map((read) => TaskSummaryCardMessage.ChangedSiblings({ read })),
					),
			),
			hotkeyEnabled &&
				Subscription.make(
					'next-step-hotkey',
					taskNextStepHotkeyStream().pipe(Stream.map(() => TaskSummaryCardMessage.PressedNextStepHotkey())),
				),
		]
	},
	view: (h, model) => {
		const { taskId, task, sessions, isOwner, canEditTask, canCreateSession, workspaceSetupRow, isTerminalOpen } =
			h.props
		const ownerId = task.resource_owner_user_id
		const ownerMember = model.orgMembers.membersMap.get(ownerId)
		const { ownerFullName, ownerInitials } = resolveTaskOwnerDisplay(ownerId, ownerMember)
		const canReassignOwner = canReassignTaskOwner(isOwner, model.role, model.roles)
		const nextStep = taskNextStepOf({
			nextStepData: model.nextStep.nextStepData,
			siblingSessionId: siblingSessionIdOfModel(model.nextStep, model.siblings),
		})
		const hostId = h.props.userHostId ?? firstOnlineHostIdOf(model.hosts.data)
		return h.div.class('shrink-0').children(
			h.div.class('bg-foreground/6 p-4 font-mono').children(
				TaskSummary(h, {
					props: {
						task: {
							...task,
							workspace_spec: task.workspace_spec ?? null,
							workspace_state: task.workspace_state ?? null,
						},
						hostId,
						nextStepType: nextStep.nextStepData?.nextStepType ?? null,
						nextStepLabelOverride: nextStep.nextStepLabelOverride,
						nextStepVariant: nextStep.siblingSessionId ? 'outline' : undefined,
						hideActionsAndArtifacts: sessions.length === 0,
						workspaceSetupStatus: workspaceSetupStatusOf(workspaceSetupRow),
						resourceOwnerUserId: ownerId,
						isEditHidden: !canEditTask,
						isCreateSessionHidden: !canCreateSession,
						ownerDisplayName: ownerFullName,
						ownerInitials,
						ownerProfilePictureUrl: ownerMember?.profilePictureUrl,
						participantMembers: projectTaskSessionCreators(ownerId, sessions, model.orgMembers.membersMap),
						canReassignOwner,
						canToggleTerminal: isDesktop() && canEditTask,
						isTerminalOpen,
						command: h.props.command,
					},
					onEmit: {
						RequestedCreateSession: () => TaskSummaryCardMessage.RequestedCreateSessionSummary(),
						RequestedProceedToNextStep: () => TaskSummaryCardMessage.RequestedProceedToNextStep(),
						RequestedWorkspaceFocus: () => TaskSummaryCardMessage.RequestedWorkspaceFocusSummary(),
						RequestedToggleTerminal: () => TaskSummaryCardMessage.RequestedToggleTerminalSummary(),
						RequestedOpenOwnerReassignment: () => TaskSummaryCardMessage.RequestedOpenOwnerReassignment(),
						ChangedEditing: ({ isEditing }) => TaskSummaryCardMessage.ChangedSummaryEditing({ isEditing }),
					},
				}),
			),
			(canReassignOwner || model.ownerDialogOpen) &&
				OwnerReassignmentDialog(h, {
					props: {
						open: model.ownerDialogOpen,
						taskId,
						taskName: task.name,
						currentOwnerUserId: ownerId,
					},
					onEmit: { RequestedClose: () => TaskSummaryCardMessage.RequestedCloseOwnerReassignment() },
				}),
		)
	},
})
