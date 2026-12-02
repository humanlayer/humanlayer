import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Session } from '@humanlayer/db/tables/sessions'
import type { Task } from '@humanlayer/db/tables/tasks'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { Ellipsis } from 'lucide'

import { readApi } from '@/effect-ui/query.ui'
import { navigate } from '@/effect-ui/router.ui'
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '@/minimalist/components/Menu.ui'
import { PromptAccessDialog } from '@/minimalist/components/PromptAccessDialog.ui'
import { TextDialog } from '@/minimalist/components/TextDialog.ui'
import { canManageSessionStream, multiplayerPromptingEnabledStream } from '@/minimalist/lib/access.ui'
import {
	type AutoAdvanceRead,
	autoAdvanceOf,
	noAutoAdvanceRead,
	taskAutoAdvanceStream,
	toggleAutoAdvance,
} from '@/minimalist/lib/auto-advance.ui'
import { taskRowStream } from '@/minimalist/lib/data.ui'
import { sessionName } from '@/minimalist/lib/session-name'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'
import { ActionState, canRunAction, idleAction, startedAction } from '@/minimalist/lib/use-action.ui'
import type { ArchiveTarget } from '@/minimalist/lib/use-archive.ui'
import { archiveTarget } from '@/minimalist/lib/use-archive.ui'
import { copyText } from '@/minimalist/lib/use-copy.ui'
import { getSessionShareUrl } from '@/utils/sharing-links'

export const ThreadActionsProps = Schema.Struct({ session: opaque<Session>() })
export type ThreadActionsProps = typeof ThreadActionsProps.Type

const Rename = Schema.Literals(['task', 'session'])

export const ThreadActionsMessage = UiSchema.TaggedEnum({
	ChangedTask: { task: Schema.NullOr(opaque<Task>()) },
	ChangedCanManage: { canManage: Schema.Boolean },
	ChangedSharingEnabled: { enabled: Schema.Boolean },
	ChangedAutoAdvance: { read: opaque<AutoAdvanceRead>() },
	ClickedMenuButton: {},
	RequestedCloseMenu: {},
	ClickedNewSession: {},
	ClickedRenameTask: {},
	ClickedToggleAutoAdvance: {},
	ClickedArchiveTask: {},
	ClickedRenameSession: {},
	ClickedShare: {},
	ClickedArchiveSession: {},
	ClickedCopyLink: {},
	RequestedCloseSharing: {},
	RequestedToastSharing: { text: Schema.String },
	RequestedCloseRename: {},
	SettledArchive: {},
	FailedToggleAutoAdvance: {},
})

const GoToNewSession = Command.make(
	'app/minimalist/GoToNewSession',
	{ args: { taskId: Schema.String } },
	({ taskId }) => navigate({ to: '/', search: { task: taskId } }).pipe(Effect.as(Component.noop)),
)

// Archives and waits, so the button stays disabled while it saves. The toasts, with their Undo, come from `archiveTarget`.
const ArchiveThreadTarget = Command.make(
	'app/minimalist/ArchiveThreadTarget',
	{ args: { target: opaque<ArchiveTarget>(), archived: Schema.Boolean } },
	({ target, archived }) =>
		Effect.promise(() => archiveTarget(target, archived)).pipe(Effect.as(ThreadActionsMessage.SettledArchive())),
)

const ToggleAutoAdvance = Command.make(
	'app/minimalist/ToggleAutoAdvance',
	{ args: { read: opaque<AutoAdvanceRead>() } },
	({ read }) =>
		toggleAutoAdvance(read).pipe(
			Effect.match({
				onSuccess: () => Component.noop,
				onFailure: () => ThreadActionsMessage.FailedToggleAutoAdvance(),
			}),
		),
)

const CopySessionLink = Command.make(
	'app/minimalist/CopySessionLink',
	{ args: { sessionId: Schema.String } },
	({ sessionId }) =>
		Effect.sync(() =>
			copyText(
				getSessionShareUrl(sessionId),
				'Session link copied',
				'Could not copy the session link. Copy the address from your browser.',
			),
		).pipe(Effect.as(Component.noop)),
)

/**
 * The title bar's "⋯" button: its menu of task and session actions, and the dialogs they open (rename, and who may prompt).
 * It draws a wrapper with `display: contents` around the button and its dialogs, so the button stays a flex item of the
 * title bar, and `flex-shrink: 0` on it stands in for the title bar's `> .iconbtn` rule, which a wrapper hides it from.
 *   ThreadActions(h, { props: { session } })
 * Draw it where a `UiProvider` is above, for the toasts.
 */
export const ThreadActions = Html.component({
	name: 'ThreadActions',
	props: ThreadActionsProps,
	model: Schema.Struct({
		open: Schema.Boolean,
		rename: Schema.NullOr(Rename),
		sharing: Schema.Boolean,
		task: Schema.NullOr(opaque<Task>()),
		canManage: Schema.Boolean,
		sharingEnabled: Schema.Boolean,
		autoAdvance: opaque<AutoAdvanceRead>(),
		archive: ActionState,
	}),
	message: ThreadActionsMessage,
	restore: false,
}).make({
	init: () => ({
		open: false,
		rename: null,
		sharing: false,
		task: null,
		canManage: false,
		sharingEnabled: false,
		autoAdvance: noAutoAdvanceRead,
		archive: idleAction,
	}),
	update: {
		ChangedTask: ($, { task }) => $.evolve({ task }),
		ChangedCanManage: ($, { canManage }) => $.evolve({ canManage }),
		ChangedSharingEnabled: ($, { enabled }) => $.evolve({ sharingEnabled: enabled }),
		ChangedAutoAdvance: ($, { read }) => $.evolve({ autoAdvance: read }),
		ClickedMenuButton: ($) => $.evolve({ open: true }),
		RequestedCloseMenu: ($) => $.evolve({ open: false }),
		ClickedNewSession: ($) => {
			const closed = $.evolve({ open: false })
			const { task } = $.model
			return task ? closed.run(GoToNewSession.make({ taskId: task.id })) : closed
		},
		ClickedRenameTask: ($) => $.evolve({ open: false, rename: 'task' }),
		ClickedToggleAutoAdvance: ($) => $.run(ToggleAutoAdvance.make({ read: $.model.autoAdvance })),
		ClickedArchiveTask: ($) => {
			const closed = $.evolve({ open: false })
			const { task } = $.model
			if (!task || !canRunAction($.model.archive)) {
				return closed
			}
			return closed
				.evolve({ archive: startedAction })
				.run(ArchiveThreadTarget.make({ target: { kind: 'task', id: task.id }, archived: !task.archived }))
		},
		ClickedRenameSession: ($) => $.evolve({ open: false, rename: 'session' }),
		ClickedShare: ($) => $.evolve({ open: false, sharing: true }),
		ClickedArchiveSession: ($) => {
			const closed = $.evolve({ open: false })
			const { session } = $.props
			if (!canRunAction($.model.archive)) {
				return closed
			}
			return closed.evolve({ archive: startedAction }).run(
				ArchiveThreadTarget.make({
					target: { kind: 'session', id: session.id },
					archived: !session.archived,
				}),
			)
		},
		ClickedCopyLink: ($) => $.evolve({ open: false }).run(CopySessionLink.make({ sessionId: $.props.session.id })),
		RequestedCloseSharing: ($) => $.evolve({ sharing: false }),
		RequestedToastSharing: ($, { text }) => $.send(UiProvider, UiStateMessage.ShowedToast({ text })),
		RequestedCloseRename: ($) => $.evolve({ rename: null }),
		SettledArchive: ($) => $.evolve({ archive: idleAction }),
		FailedToggleAutoAdvance: ($) =>
			$.send(UiProvider, UiStateMessage.ShowedToast({ text: 'Could not change auto-advance. Try again.' })),
	},
	subscriptions: ({ props }) => {
		const { session } = props
		return [
			Subscription.make('task', [session.task_id ?? null], ([taskId]) =>
				taskRowStream(taskId).pipe(
					Stream.map((read) => ThreadActionsMessage.ChangedTask({ task: read.data?.[0] ?? null })),
				),
			),
			Subscription.make(
				'can-manage',
				[session.task_id ?? null, session.resource_owner_user_id, session.created_by],
				([taskId, ownerId, createdBy]) =>
					canManageSessionStream(taskId, ownerId, createdBy).pipe(
						Stream.map((canManage) => ThreadActionsMessage.ChangedCanManage({ canManage })),
					),
			),
			Subscription.make(
				'sharing-enabled',
				multiplayerPromptingEnabledStream().pipe(
					Stream.map((enabled) => ThreadActionsMessage.ChangedSharingEnabled({ enabled })),
				),
			),
			Subscription.make('auto-advance', [session.task_id ?? null], ([taskId]) =>
				taskAutoAdvanceStream(taskId).pipe(
					Stream.map((read) => ThreadActionsMessage.ChangedAutoAdvance({ read })),
				),
			),
		]
	},
	view: (h, model) => {
		const { session } = h.props
		const { open, rename, sharing, task, canManage, sharingEnabled, autoAdvance, archive } = model
		const advance = autoAdvanceOf(autoAdvance)
		const anchorId = h.id('thread-actions')
		return h.div.style({ display: 'contents' }).children(
			h.button
				.attrs({
					type: 'button',
					id: anchorId,
					'aria-label': 'Task and session actions',
					title: 'Task and session actions',
				})
				.class('iconbtn')
				.style({ flexShrink: '0' })
				.disabled(archive.pending)
				.on('click', ThreadActionsMessage.ClickedMenuButton())
				.children(Icon(h, 'Ellipsis', Ellipsis, { class: 'i' })),
			Menu(h, {
				props: { anchorId, open, placement: 'below-end' },
				onEmit: { RequestedClose: () => ThreadActionsMessage.RequestedCloseMenu() },
				slots: {
					body: [
						task ? MenuLabel(h).key('task-label').children('Task') : null,
						task
							? MenuItem(h, {
									label: 'New session',
									onSelect: ThreadActionsMessage.ClickedNewSession(),
								}).key('new-session')
							: null,
						task
							? MenuItem(h, {
									label: 'Rename task',
									onSelect: ThreadActionsMessage.ClickedRenameTask(),
								}).key('rename-task')
							: null,
						task && advance.available
							? MenuItem(h, {
									label: 'Continue to the next phase on its own',
									checked: advance.on,
									onSelect: ThreadActionsMessage.ClickedToggleAutoAdvance(),
								}).key('auto-advance')
							: null,
						task
							? MenuItem(h, {
									label: task.archived ? 'Unarchive task' : 'Archive task',
									detail: 'Sessions and files are preserved',
									onSelect: ThreadActionsMessage.ClickedArchiveTask(),
								}).key('archive-task')
							: null,
						task ? MenuSeparator(h).key('task-separator') : null,
						MenuLabel(h).key('session-label').children('Session'),
						canManage
							? MenuItem(h, {
									label: 'Rename session',
									onSelect: ThreadActionsMessage.ClickedRenameSession(),
								}).key('rename-session')
							: null,
						canManage
							? MenuItem(h, {
									label: 'Let teammates prompt…',
									detail: sharingEnabled
										? undefined
										: 'An admin turned this off for your organization',
									disabled: !sharingEnabled,
									onSelect: ThreadActionsMessage.ClickedShare(),
								}).key('share')
							: null,
						canManage
							? MenuItem(h, {
									label: session.archived ? 'Unarchive session' : 'Archive session',
									onSelect: ThreadActionsMessage.ClickedArchiveSession(),
								}).key('archive-session')
							: null,
						MenuItem(h, {
							label: 'Copy session link',
							onSelect: ThreadActionsMessage.ClickedCopyLink(),
						}).key('copy-link'),
					],
				},
			}),
			sharing
				? PromptAccessDialog(h, {
						props: { session },
						onEmit: {
							RequestedClose: () => ThreadActionsMessage.RequestedCloseSharing(),
							RequestedToast: ({ text }) => ThreadActionsMessage.RequestedToastSharing({ text }),
						},
					})
				: null,
			rename
				? TextDialog(h, {
						props: {
							title: rename === 'task' ? 'Rename task' : 'Rename session',
							initialValue: rename === 'task' ? (task?.name ?? '') : sessionName(session, ''),
							submitLabel: 'Save name',
							onSave: (name) =>
								rename === 'task' && session.task_id
									? readApi().client.tasks.update({ taskId: session.task_id, name })
									: readApi().client.sessions.update({ sessionId: session.id, title: name }),
						},
						onEmit: { RequestedClose: () => ThreadActionsMessage.RequestedCloseRename() },
					})
				: null,
		)
	},
})
