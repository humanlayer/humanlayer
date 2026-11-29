import { Command as UiCommand, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	CommandRoot,
} from '@humanlayer/ui/components/command.ui'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { Check, FolderKanban, Unlink } from 'lucide'

import {
	assignSessionTask,
	type SessionTaskOption,
	sessionTaskOptionsStream,
} from '@/hooks/session-detail/useSessionTaskAssignment.ui'
import type { SessionActionsUser } from '@/hooks/useSessionActions.ui'
import { userInfoStream } from '@/hooks/useUserInfo.ui'
import { cn } from '@/lib/utils'

const TASK_GROUP = 'tasks'

export const SessionTaskAssignmentDialogProps = Schema.Struct({
	session: Schema.Struct({ id: Schema.String, task_id: Schema.NullOr(Schema.String) }),
	open: Schema.Boolean,
})

// `onOpenChange(false)`: the dialog has no trigger, so it never asks to open. It also follows every change of task.
export const SessionTaskAssignmentDialogEvents = UiSchema.TaggedEnum({ RequestedClose: {} })

const SessionTaskAssignmentDialogMessage = UiSchema.TaggedEnum({
	ChangedTaskOptions: { options: opaque<ReadonlyArray<SessionTaskOption>>() },
	ChangedUser: { user: opaque<SessionActionsUser>() },
	ChangedTask: { taskId: Schema.NullOr(Schema.String) },
	RequestedCloseDialog: {},
})
const Msg = SessionTaskAssignmentDialogMessage

// Until the user's info has loaded, a write carries empty ids, as the hook's did.
const UNKNOWN_USER: SessionActionsUser = { dbOrganizationId: undefined, userId: undefined }

const AssignSessionTask = UiCommand.make(
	'app/sessionDetail/AssignSessionTask',
	{
		args: {
			user: opaque<SessionActionsUser>(),
			sessionId: Schema.String,
			currentTaskId: Schema.NullOr(Schema.String),
			taskId: Schema.NullOr(Schema.String),
		},
	},
	({ user, sessionId, currentTaskId, taskId }) =>
		assignSessionTask(user, { sessionId, currentTaskId, taskId }).pipe(Effect.as(Component.noop)),
)

// cmdk scored each item by its `value`, the task's name. Two tasks with one name need values that tell them apart.
const valuesOf = (tasks: ReadonlyArray<SessionTaskOption>): ReadonlyMap<string, SessionTaskOption> => {
	const byValue = new Map<string, SessionTaskOption>()
	for (const task of tasks) {
		byValue.set(byValue.has(task.name) ? `${task.name} ${task.id}` : task.name, task)
	}
	return byValue
}

/**
 * Adds the session to a task, moves it, or removes it from its task. Draw it as
 * `SessionTaskAssignmentDialog(h, { props: { session: { id, task_id }, open }, onEmit: { RequestedClose } })`.
 */
export const SessionTaskAssignmentDialog = Html.component({
	name: 'SessionTaskAssignmentDialog',
	props: SessionTaskAssignmentDialogProps,
	model: Schema.Struct({
		taskOptions: opaque<ReadonlyArray<SessionTaskOption>>(),
		user: opaque<SessionActionsUser>(),
	}),
	message: SessionTaskAssignmentDialogMessage,
	events: SessionTaskAssignmentDialogEvents,
	restore: false,
}).make({
	init: () => ({ taskOptions: [], user: UNKNOWN_USER }),
	update: {
		ChangedTaskOptions: ($, { options }) => $.evolve({ taskOptions: options }),
		ChangedUser: ($, { user }) => $.evolve({ user }),
		RequestedCloseDialog: ($) => $.emit(SessionTaskAssignmentDialogEvents.RequestedClose()),
		ChangedTask: ($, { taskId }) => {
			const { session } = $.props
			const done = $.emit(SessionTaskAssignmentDialogEvents.RequestedClose())
			if (taskId === session.task_id) {
				return done
			}
			return done.run(
				AssignSessionTask.make({
					user: $.model.user,
					sessionId: session.id,
					currentTaskId: session.task_id,
					taskId,
				}),
			)
		},
	},
	subscriptions: ({ props }) => [
		Subscription.make('task-options', [props.session.task_id], ([taskId]) =>
			sessionTaskOptionsStream(taskId).pipe(Stream.map((options) => Msg.ChangedTaskOptions({ options }))),
		),
		Subscription.make('user-info', userInfoStream().pipe(Stream.map((user) => Msg.ChangedUser({ user })))),
	],
	view: (h, model) => {
		const { session, open } = h.props
		const hasTask = Boolean(session.task_id)
		const byValue = valuesOf(model.taskOptions)

		return Dialog(h, {
			props: { open },
			onEmit: { RequestedOpen: () => undefined, RequestedClose: () => Msg.RequestedCloseDialog() },
			view: (dialog) =>
				DialogContent(h, dialog, {
					class: 'gap-0 overflow-hidden p-0 sm:max-w-md',
					children: [
						DialogHeader(h, { class: 'border-b px-4 py-4' }).children(
							DialogTitle(h, dialog).children(hasTask ? 'Change task' : 'Add to task'),
							DialogDescription(h, dialog).children(
								hasTask ? 'Choose a new task for this session.' : 'Choose a task for this session.',
							),
						),
						Command(h, {
							props: {
								items: [...byValue].map(([value, task]) => ({
									value,
									keywords: [task.id],
									group: TASK_GROUP,
								})),
							},
							onEmit: {
								Typed: () => undefined,
								Picked: ({ value }) => {
									const task = byValue.get(value)
									return task === undefined ? undefined : Msg.ChangedTask({ taskId: task.id })
								},
								Highlighted: () => undefined,
							},
							view: (command) =>
								CommandRoot(h, command, { class: 'rounded-none' }).children(
									CommandInput(h, command, { placeholder: 'Search tasks...' }),
									CommandList(h, command, {
										class: 'max-h-72',
										children: [
											CommandEmpty(h, command, { children: ['No tasks found.'] }),
											...command.layout.map((segment) =>
												CommandGroup(h, {
													group: TASK_GROUP,
													children: segment.items.map((item) => {
														const task = byValue.get(item.value)
														return CommandItem(h, command, {
															value: item.value,
															children:
																task === undefined
																	? []
																	: [
																			Icon(h, 'FolderKanban', FolderKanban, {
																				class: 'h-4 w-4 shrink-0',
																			}),
																			h.span
																				.class('min-w-0 flex-1 truncate')
																				.children(task.name),
																			task.archived
																				? h.span
																						.class(
																							'text-xs text-muted-foreground',
																						)
																						.children('Archived')
																				: null,
																			Icon(h, 'Check', Check, {
																				class: cn(
																					'h-4 w-4 shrink-0',
																					task.id === session.task_id
																						? 'opacity-100'
																						: 'opacity-0',
																				),
																			}),
																		],
														}).key(item.value)
													}),
												}).key(TASK_GROUP),
											),
										],
									}),
								),
						}),
						hasTask
							? DialogFooter(h, { class: 'border-t p-3' }).children(
									Button(h, { variant: 'ghost', class: 'text-destructive hover:text-destructive' })
										.on('click', Msg.ChangedTask({ taskId: null }))
										.children(Icon(h, 'Unlink', Unlink, { class: 'h-4 w-4' }), 'Remove from task'),
								)
							: null,
					],
				}) ?? h.text(''),
		})
	},
})
