import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { TriangleAlert, UserRoundCog } from 'lucide'
import { toast } from 'sonner'

import { AuthBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { readApi } from '@/effect-ui/query.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { optimisticMutation } from '@/hooks/useOptimisticMutation.ui'
import { type OrgMember } from '@/hooks/useOrgMembers.ui'
import { activeOrgMembersStream } from '@/hooks/useOrgMembers.ui'
import { buildTaskActions } from '@/hooks/useTaskActions'
import { captureException } from '@/integrations/sentry/sentry'

import { UserSelector } from './UserSelector.ui'

export const OwnerReassignmentDialogProps = Schema.Struct({
	open: Schema.Boolean,
	taskId: Schema.String,
	taskName: Schema.String,
	currentOwnerUserId: Schema.String,
})

// `onOpenChange(false)`: the dialog only ever asks to close.
export const OwnerReassignmentDialogEvents = UiSchema.TaggedEnum({ RequestedClose: {} })

const OwnerReassignmentDialogContentMessage = UiSchema.TaggedEnum({
	ChangedMembers: { members: opaque<ReadonlyArray<OrgMember>>() },
	PickedOwner: { userId: Schema.String },
	RequestedConfirm: {},
	RequestedClose: {},
	SucceededReassignOwner: {},
	FailedReassignOwner: { message: Schema.String },
})

const HOTKEY_OPTIONS = {
	scopes: [HOTKEY_SCOPES.TASK_OWNER_REASSIGNMENT_DIALOG],
	enableOnFormTags: true,
	enableOnContentEditable: true,
	preventDefault: true,
	stopPropagation: true,
} as const

const DEFAULT_ERROR_MESSAGE = 'Ownership could not be reassigned. Try again.'

const messageOf = (error: unknown) => (error instanceof Error ? error.message : DEFAULT_ERROR_MESSAGE)

// `useTaskActions().reassignTaskOwner` through `useOptimisticMutation`: its onSuccess toasts and closes, its onError reports.
const ReassignOwner = Command.make(
	'app/owner-reassignment-dialog/ReassignOwner',
	{ args: { taskId: Schema.String, newOwnerUserId: Schema.String } },
	({ taskId, newOwnerUserId }) =>
		Effect.suspend(() => {
			const sync = readBridge(SyncBridge)
			const syncInternal = readBridge(SyncInternalBridge)
			if (sync === null || syncInternal === null) {
				return Effect.fail(new Error(DEFAULT_ERROR_MESSAGE))
			}
			const taskActions = buildTaskActions(sync, syncInternal, readApi().client)
			return optimisticMutation<{ taskId: string; newOwnerUserId: string }, Error>(
				taskActions.reassignTaskOwner,
				{ taskId, newOwnerUserId },
			)
		}).pipe(
			Effect.tap(() => Effect.sync(() => toast.success('Task owner reassigned'))),
			Effect.tapError((error) =>
				Effect.sync(() => {
					captureException(error, {
						extra: {
							action: 'reassignTaskOwner',
							taskId,
							newOwnerUserId,
							userId: readBridge(AuthBridge).user?.id,
						},
					})
				}),
			),
			Effect.match({
				onSuccess: () => OwnerReassignmentDialogContentMessage.SucceededReassignOwner(),
				onFailure: (error) =>
					OwnerReassignmentDialogContentMessage.FailedReassignOwner({ message: messageOf(error) }),
			}),
		),
)

const shortcutLabel = () =>
	typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('mac') ? '⌘+ENTER' : 'Ctrl+ENTER'

// Escape and a press outside were prevented (`onEscapeKeyDown`, `onPointerDownOutside`): Escape is the hotkey's, and
// only the close button reaches `handleOpenChange(false)`.
const closeMessageOf = (reason: string) =>
	reason === 'close-press' ? OwnerReassignmentDialogContentMessage.RequestedClose() : undefined

export const OwnerReassignmentDialogContent = Html.component({
	name: 'OwnerReassignmentDialogContent',
	props: OwnerReassignmentDialogProps,
	model: Schema.Struct({
		members: opaque<ReadonlyArray<OrgMember>>(),
		selectedUserId: Schema.NullOr(Schema.String),
		// `useState(currentOwnerUserId)`: a seed, so the owner filter does not follow the prop.
		ownerUserId: Schema.String,
		isPending: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: OwnerReassignmentDialogContentMessage,
	events: OwnerReassignmentDialogEvents,
}).make({
	init: ({ props }) => ({
		members: [],
		selectedUserId: null,
		ownerUserId: props.currentOwnerUserId,
		isPending: false,
		error: null,
	}),
	update: {
		ChangedMembers: ($, { members }) => $.evolve({ members }),
		PickedOwner: ($, { userId }) => $.evolve({ selectedUserId: userId, error: null }),
		RequestedConfirm: ($) => {
			const { selectedUserId, isPending } = $.model
			if (selectedUserId === null || selectedUserId === '' || isPending) {
				return $.model
			}
			return $.evolve({ isPending: true, error: null }).run(
				ReassignOwner.make({ taskId: $.props.taskId, newOwnerUserId: selectedUserId }),
			)
		},
		RequestedClose: ($) => ($.model.isPending ? $.model : $.emit(OwnerReassignmentDialogEvents.RequestedClose())),
		SucceededReassignOwner: ($) =>
			$.evolve({ isPending: false }).emit(OwnerReassignmentDialogEvents.RequestedClose()),
		FailedReassignOwner: ($, { message }) => $.evolve({ isPending: false, error: message }),
	},
	subscriptions: ({ props, model }) => [
		Subscription.make(
			'owner-reassignment-members',
			activeOrgMembersStream().pipe(
				Stream.map(({ members }) => OwnerReassignmentDialogContentMessage.ChangedMembers({ members })),
			),
		),
		props.open &&
			model.selectedUserId !== null &&
			!model.isPending &&
			Subscription.make(
				'owner-reassignment-confirm-hotkey',
				hotkeyStream('mod+enter', HOTKEY_OPTIONS).pipe(
					Stream.map(() => OwnerReassignmentDialogContentMessage.RequestedConfirm()),
				),
			),
		props.open &&
			!model.isPending &&
			Subscription.make(
				'owner-reassignment-escape-hotkey',
				hotkeyStream('escape', HOTKEY_OPTIONS).pipe(
					Stream.map(() => OwnerReassignmentDialogContentMessage.RequestedClose()),
				),
			),
		props.open &&
			Subscription.make(
				'owner-reassignment-scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.TASK_OWNER_REASSIGNMENT_DIALOG,
					rootScopeDisabled: true,
					componentName: 'OwnerReassignmentDialog',
				}),
			),
	],
	view: (h, model) => {
		const eligibleMembers = model.members.filter((member) => member.id !== model.ownerUserId)
		return Dialog(h, {
			props: { open: h.props.open, finalFocus: false },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: ({ reason }) => closeMessageOf(reason),
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					class: 'w-[calc(100vw-2rem)] max-w-md gap-0 overflow-visible p-0',
					children: [
						DialogHeader(h, { class: 'min-w-0 border-b px-5 py-4' }).children(
							DialogTitle(h, dialog, { class: 'flex min-w-0 items-center gap-2 text-base' }).children(
								Icon(h, 'UserRoundCog', UserRoundCog, { class: 'h-4 w-4 text-accent' }),
								'Reassign task owner',
							),
							DialogDescription(h, dialog, { class: 'min-w-0 break-words' }).children(
								`Choose a new owner for ${h.props.taskName}.`,
							),
						),
						h.div.class('min-w-0 space-y-3 bg-muted/20 px-5 py-4 text-sm').children(
							UserSelector(h, {
								props: {
									users: eligibleMembers,
									selectedUserId: model.selectedUserId,
									placeholder: 'Select a new owner...',
									disabled: model.isPending,
								},
								onEmit: {
									Picked: ({ userId }) =>
										OwnerReassignmentDialogContentMessage.PickedOwner({ userId }),
								},
							}),
							h.div
								.class(
									'flex min-w-0 gap-2 border border-[var(--terminal-warning)]/35 bg-[var(--terminal-warning)]/10 px-3 py-2 text-foreground',
								)
								.children(
									Icon(h, 'TriangleAlert', TriangleAlert, {
										class: 'mt-0.5 h-4 w-4 shrink-0 text-[var(--terminal-warning)]',
									}),
									h.p
										.class('min-w-0 break-words')
										.children(
											'This task will be transferred to the new owner. The previous owner will still be able to manage their sessions in this task.',
										),
								),
							model.error !== null &&
								model.error !== '' &&
								h.div
									.attrs({ role: 'alert' })
									.class('border border-destructive/60 bg-destructive/10 px-3 py-2 text-destructive')
									.children(model.error),
						),
						DialogFooter(h, { class: 'min-w-0 flex-wrap border-t px-5 py-3' }).children(
							Button(h, { type: 'button', variant: 'secondary' })
								.disabled(model.isPending)
								.on('click', OwnerReassignmentDialogContentMessage.RequestedClose())
								.children('Cancel', KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('Esc')),
							Button(h, { type: 'button' })
								.disabled(
									model.selectedUserId === null || model.selectedUserId === '' || model.isPending,
								)
								.on('click', OwnerReassignmentDialogContentMessage.RequestedConfirm())
								.children(
									model.isPending ? 'Reassigning...' : 'Reassign owner',
									KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children(shortcutLabel()),
								),
						),
					],
				}) ?? h.text(''),
		})
	},
})

const OwnerReassignmentDialogMessage = UiSchema.TaggedEnum({ RequestedCloseContent: {} })

// The content is keyed on `open`, as the React component's `key` did: it starts over each time the dialog opens or closes.
export const OwnerReassignmentDialog = Html.component({
	name: 'OwnerReassignmentDialog',
	props: OwnerReassignmentDialogProps,
	model: Schema.Struct({}),
	message: OwnerReassignmentDialogMessage,
	events: OwnerReassignmentDialogEvents,
}).make({
	init: () => ({}),
	update: {
		RequestedCloseContent: ($) => $.emit(OwnerReassignmentDialogEvents.RequestedClose()),
	},
	view: (h) =>
		OwnerReassignmentDialogContent(h, {
			key: h.props.open ? 'open' : 'closed',
			props: h.props,
			onEmit: { RequestedClose: () => OwnerReassignmentDialogMessage.RequestedCloseContent() },
		}),
})
