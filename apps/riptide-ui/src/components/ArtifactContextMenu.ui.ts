import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuSeparator,
	ContextMenuTrigger,
} from '@humanlayer/ui/components/context-menu.ui'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from '@humanlayer/ui/components/dropdown-menu.ui'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Predicate, Schema, Stream } from 'effect'
import { MoreHorizontal } from 'lucide'

import { createArtifactActions } from '@/actions/artifacts'
import { ApiBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { localTaskArtifactDirectoryStream } from '@/hooks/useLocalTaskArtifactDirectory.ui'

import {
	ArtifactActionsMenuItems,
	type ArtifactActionValue,
	artifactActionsMenuEntries,
	runArtifactAction,
} from './ArtifactActionsMenuItems.ui'
import { DeleteArtifactConfirmDialog } from './DeleteArtifactConfirmDialog.ui'

// `artifactId` is the artifact's id in the database: when present the menu has the cloud actions. `shareKey`, `shareEnabled`
// and `isOwner` of the React props were never read, so the port leaves them out.
export const ArtifactContextMenuProps = Schema.Struct({
	artifactId: Schema.optional(Schema.String),
	taskId: Schema.String,
	fileName: Schema.String,
	filePath: Schema.String,
	canDelete: Schema.Boolean,
})

const PendingDeleteArtifact = Schema.Struct({ id: Schema.String, fileName: Schema.String })

const ArtifactContextMenuMessage = UiSchema.TaggedEnum({
	ChangedWorkingDirectory: { directory: Schema.NullOr(Schema.String) },
	ChangedConfirmBeforeDeleting: { value: Schema.Boolean },
	PickedAction: { value: Schema.String },
	RequestedSilenceDeleteDialog: {},
	ConfirmedDeleteDialog: {},
	CancelledDeleteDialog: {},
	RequestedCloseDeleteDialog: {},
})
const Msg = ArtifactContextMenuMessage

// Every action the menus run themselves; `'delete'` is the component's own.
const RUNNABLE_ACTIONS = ['copy-contents', 'share', 'open-in-editor', 'copy-path', 'copy-relative-path'] as const
const RunnableAction = Schema.Literals(RUNNABLE_ACTIONS)

const runnableActionOf = (value: string): Exclude<ArtifactActionValue, 'delete'> | undefined =>
	RUNNABLE_ACTIONS.find((action) => action === value)

const RunArtifactMenuAction = Command.make(
	'app/artifact-context-menu/RunArtifactMenuAction',
	{
		args: {
			value: RunnableAction,
			artifactId: Schema.optional(Schema.String),
			filePath: Schema.String,
			workingDirectory: Schema.NullOr(Schema.String),
		},
	},
	({ value, artifactId, filePath, workingDirectory }) =>
		runArtifactAction(value, { artifactId, filePath, workingDirectory, sharingSource: 'artifact-list' }).pipe(
			Effect.as(Component.noop),
		),
)

// `artifactActions.deleteArtifact({ artifactId })`.
const DeleteArtifact = Command.make(
	'app/artifact-context-menu/DeleteArtifact',
	{ args: { artifactId: Schema.String } },
	({ artifactId }) =>
		Effect.suspend(() => {
			const sync = readBridge(SyncBridge)
			const syncInternal = readBridge(SyncInternalBridge)
			if (sync === null || syncInternal === null) {
				return Effect.die(new Error('useSync must be used within a SyncProvider'))
			}
			const actions = createArtifactActions(
				sync.artifactsMetadataCollection,
				{ artifacts: readBridge(ApiBridge).client.artifacts },
				syncInternal.confirmTx.artifactsMetadata,
			)
			return Effect.sync(() => {
				actions.deleteArtifact({ artifactId })
			})
		}).pipe(Effect.as(Component.noop)),
)

// `setConfirmBeforeDeletingArtifacts(!silenced)`.
const WriteConfirmBeforeDeleting = Command.make(
	'app/artifact-context-menu/WriteConfirmBeforeDeleting',
	{ args: { value: Schema.Boolean } },
	({ value }) =>
		Effect.sync(() => {
			useSettingsStore.getState().setConfirmBeforeDeletingArtifacts(value)
		}).pipe(Effect.as(Component.noop)),
)

// The row's actions: a context menu over the row and a "more" button that opens the same actions as a dropdown.
// The artifact row's own button is the `children` slot. The confirm dialog and both popups are drawn inside the row's
// `relative` box, before the "more" button, so the button stays the last child.
// Draw it as `ArtifactContextMenu(h, { props: { artifactId?, taskId, fileName, filePath, canDelete }, slots: { children } })`.
export const ArtifactContextMenu = Html.component({
	name: 'ArtifactContextMenu',
	props: ArtifactContextMenuProps,
	model: Schema.Struct({
		// `useLocalTaskArtifactDirectory(taskId)`: null until a read arrives.
		workingDirectory: Schema.NullOr(Schema.String),
		confirmBeforeDeleting: Schema.Boolean,
		deleteDialogOpen: Schema.Boolean,
		pendingDeleteArtifact: Schema.NullOr(PendingDeleteArtifact),
	}),
	message: ArtifactContextMenuMessage,
	slots: ['children'],
	restore: false,
}).make({
	init: () => ({
		workingDirectory: null,
		confirmBeforeDeleting: useSettingsStore.getState().confirmBeforeDeletingArtifacts,
		deleteDialogOpen: false,
		pendingDeleteArtifact: null,
	}),
	update: {
		ChangedWorkingDirectory: ($, { directory }) => $.evolve({ workingDirectory: directory }),
		ChangedConfirmBeforeDeleting: ($, { value }) => $.evolve({ confirmBeforeDeleting: value }),
		// `handleDelete` for `'delete'`; every other entry is `runArtifactAction`.
		PickedAction: ($, { value }) => {
			const { artifactId, fileName, filePath } = $.props
			if (value === 'delete') {
				if (!artifactId) {
					return $.model
				}
				if (!$.model.confirmBeforeDeleting) {
					return $.evolve({}).run(DeleteArtifact.make({ artifactId }))
				}
				return $.evolve({ pendingDeleteArtifact: { id: artifactId, fileName }, deleteDialogOpen: true })
			}
			const action = runnableActionOf(value)
			if (action === undefined) {
				return $.model
			}
			return $.evolve({}).run(
				RunArtifactMenuAction.make({
					value: action,
					artifactId,
					filePath,
					workingDirectory: $.model.workingDirectory,
				}),
			)
		},
		// `onSilencedChange(true)`.
		RequestedSilenceDeleteDialog: ($) => $.evolve({}).run(WriteConfirmBeforeDeleting.make({ value: false })),
		ConfirmedDeleteDialog: ($) => {
			const pending = $.model.pendingDeleteArtifact
			const cleared = $.evolve({ pendingDeleteArtifact: null })
			return pending === null ? cleared : cleared.run(DeleteArtifact.make({ artifactId: pending.id }))
		},
		CancelledDeleteDialog: ($) => $.evolve({ pendingDeleteArtifact: null }),
		RequestedCloseDeleteDialog: ($) => $.evolve({ deleteDialogOpen: false }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('working-directory', [props.taskId], ([taskId]) =>
			localTaskArtifactDirectoryStream(taskId).pipe(
				Stream.map((directory) => Msg.ChangedWorkingDirectory({ directory })),
			),
		),
		Subscription.make(
			'confirm-before-deleting',
			zustandStream(useSettingsStore, (state) => state.confirmBeforeDeletingArtifacts).pipe(
				Stream.map((value) => Msg.ChangedConfirmBeforeDeleting({ value })),
			),
		),
	],
	view: (h, model) => {
		const { artifactId, fileName, filePath, canDelete } = h.props
		// `onDelete={artifactId ? handleDelete : undefined}` and `canDelete`.
		const entries = artifactActionsMenuEntries({
			artifactId,
			filePath,
			workingDirectory: model.workingDirectory,
			showDelete: !!artifactId && canDelete,
		})
		const items = entries.flatMap((entry) =>
			Predicate.isTagged(entry, 'Item') ? [{ value: entry.value, label: entry.label }] : [],
		)
		const picked = ({ value }: { readonly value: string }) => Msg.PickedAction({ value })

		return DropdownMenu(h, {
			key: 'actions',
			props: { items, align: 'end' },
			onEmit: { RequestedOpen: () => undefined, RequestedClose: () => undefined, Picked: picked },
			view: (menu) =>
				ContextMenu(h, {
					key: 'context',
					props: { items },
					onEmit: { RequestedOpen: () => undefined, RequestedClose: () => undefined, Picked: picked },
					view: (contextMenu) =>
						ContextMenuTrigger(
							h,
							contextMenu,
							h.div.class('relative').children(
								h.slots.children,
								ContextMenuContent(h, contextMenu, {
									class: 'w-56',
									children: ArtifactActionsMenuItems(entries, {
										item: (entry, key) =>
											ContextMenuItem(h, contextMenu, {
												value: entry.value,
												variant: entry.destructive ? 'destructive' : undefined,
											})
												.key(key)
												.children(entry.label),
										separator: (key) => ContextMenuSeparator(h, contextMenu).key(key),
									}),
								}),
								DropdownMenuContent(h, menu, {
									class: 'w-56',
									children: ArtifactActionsMenuItems(entries, {
										item: (entry, key) =>
											DropdownMenuItem(h, menu, {
												value: entry.value,
												variant: entry.destructive ? 'destructive' : undefined,
												children: [entry.label],
											}).key(key),
										separator: (key) => DropdownMenuSeparator(h, menu).key(key),
									}),
								}),
								DeleteArtifactConfirmDialog(h, {
									props: {
										open: model.deleteDialogOpen,
										fileName: model.pendingDeleteArtifact?.fileName ?? '',
									},
									onEmit: {
										RequestedSilence: () => Msg.RequestedSilenceDeleteDialog(),
										Confirmed: () => Msg.ConfirmedDeleteDialog(),
										Cancelled: () => Msg.CancelledDeleteDialog(),
										RequestedClose: () => Msg.RequestedCloseDeleteDialog(),
									},
								}),
								DropdownMenuTrigger(
									menu,
									Button(h, {
										variant: 'ghost',
										size: 'icon',
										class: 'absolute right-1.5 top-1/2 h-6 w-6 -translate-y-1/2 text-[var(--terminal-accent)]',
									})
										.attr('aria-label', `Actions for ${fileName}`)
										// React's `stopPropagation()` on the trigger's click: a handler of any kind keeps the row's click off it.
										.on('click', () => undefined),
								).children(Icon(h, 'Ellipsis', MoreHorizontal, { class: 'h-3.5 w-3.5' })),
							),
						),
				}),
		})
	},
})
