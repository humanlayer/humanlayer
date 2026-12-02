import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Session } from '@humanlayer/db/tables/sessions'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { createArtifactActions } from '@/actions/artifacts'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { readApi } from '@/effect-ui/query.ui'
import { artifactContentStream } from '@/hooks/live-queries/useArtifactContent.ui'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts.ui'
import { type EditorType, useSettingsStore } from '@/hooks/stores/settingsStore'
import { useUnreadStore } from '@/hooks/stores/unreadStore'
import { localTaskArtifactDirectoryStream } from '@/hooks/useLocalTaskArtifactDirectory.ui'
import { signedInTaskPermissionsStream } from '@/hooks/useTaskPermissions.ui'
import { openInEditor } from '@/integrations/desktop/editor'
import { EDITOR_OPTIONS } from '@/lib/preferences'
import { isElectron, isTauri } from '@/lib/utils'
import { Menu, MenuItem, MenuSeparator } from '@/minimalist/components/Menu.ui'
import { PromptAccessDialog } from '@/minimalist/components/PromptAccessDialog.ui'
import { TextDialog } from '@/minimalist/components/TextDialog.ui'
import { canManageSessionStream, multiplayerPromptingEnabledStream } from '@/minimalist/lib/access.ui'
import { artifactName, isImageArtifact } from '@/minimalist/lib/artifacts'
import { taskRowStream } from '@/minimalist/lib/data.ui'
import { sessionName } from '@/minimalist/lib/session-name'
import { archiveTarget } from '@/minimalist/lib/use-archive.ui'
import { copyText } from '@/minimalist/lib/use-copy.ui'
import { getAuthenticatedArtifactUrl } from '@/utils/artifact-links'
import { getSessionShareUrl } from '@/utils/sharing-links'

/** What a session row's menu asks its row to open once the menu closes. */
export type SessionDialog = 'rename' | 'share'

// -- A session row's menu ----------------------------------------------------------------------------------------------

export const SessionRowMenuProps = Schema.Struct({
	// The `id` of the row's element the menu hangs from: it gets `aria-expanded` while the menu is open.
	anchorId: Schema.String,
	session: opaque<Session>(),
	selected: Schema.Boolean,
})
export type SessionRowMenuProps = typeof SessionRowMenuProps.Type

export const SessionRowMenuEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
	// What the row opens once the menu has closed.
	RequestedDialog: { dialog: Schema.Literals(['rename', 'share']) },
})

export const SessionRowMenuMessage = UiSchema.TaggedEnum({
	ChangedCanManage: { canManage: Schema.Boolean },
	ChangedSharingEnabled: { enabled: Schema.Boolean },
	ChangedUnread: { unread: Schema.Boolean },
	RequestedCloseMenu: {},
	ClickedRename: {},
	ClickedToggleRead: {},
	ClickedShare: {},
	ClickedArchive: {},
	ClickedCopyLink: {},
	ClickedOpenInNewWindow: {},
	CompletedSessionAction: {},
})

// What a row item does once the menu is asked to close. It runs in a Command, which finishes before the menu closes.
const RunSessionAction = Command.make(
	'app/minimalist/RunSessionAction',
	{ args: { action: opaque<() => void>() } },
	({ action }) => Effect.sync(action).pipe(Effect.as(SessionRowMenuMessage.CompletedSessionAction())),
)

/**
 * A session row's right-click menu. Draw it only while open, so the rows don't each read permissions. Rename and teammate
 * prompting ask the row to open a dialog (`SessionRowDialog`) once the menu has closed:
 *   SessionRowMenu(h, { props: { anchorId, session, selected }, onEmit: { RequestedClose: ..., RequestedDialog: ... } })
 */
export const SessionRowMenu = Html.component({
	name: 'SessionRowMenu',
	props: SessionRowMenuProps,
	model: Schema.Struct({ canManage: Schema.Boolean, sharingEnabled: Schema.Boolean, unread: Schema.Boolean }),
	message: SessionRowMenuMessage,
	events: SessionRowMenuEvents,
	restore: false,
}).make({
	init: ({ props }) => ({
		canManage: false,
		sharingEnabled: useSettingsStore.getState().orgSettings.multiplayerPromptingEnabled,
		unread: useUnreadStore.getState().unreadSessionIds.has(props.session.id),
	}),
	update: {
		ChangedCanManage: ($, { canManage }) => $.evolve({ canManage }),
		ChangedSharingEnabled: ($, { enabled }) => $.evolve({ sharingEnabled: enabled }),
		ChangedUnread: ($, { unread }) => $.evolve({ unread }),
		RequestedCloseMenu: ($) => $.emit(SessionRowMenuEvents.RequestedClose()),
		ClickedRename: ($) =>
			$.emit(SessionRowMenuEvents.RequestedClose(), SessionRowMenuEvents.RequestedDialog({ dialog: 'rename' })),
		ClickedShare: ($) =>
			$.emit(SessionRowMenuEvents.RequestedClose(), SessionRowMenuEvents.RequestedDialog({ dialog: 'share' })),
		ClickedToggleRead: ($) => {
			const { id } = $.props.session
			return $.run(
				RunSessionAction.make({
					action: () =>
						$.model.unread
							? useUnreadStore.getState().markRead(id)
							: useUnreadStore.getState().markUnread(id),
				}),
			)
		},
		ClickedArchive: ($) => {
			const { session } = $.props
			return $.run(
				RunSessionAction.make({
					action: () => void archiveTarget({ kind: 'session', id: session.id }, !session.archived),
				}),
			)
		},
		ClickedCopyLink: ($) => {
			const { id } = $.props.session
			return $.run(
				RunSessionAction.make({
					action: () =>
						copyText(
							getSessionShareUrl(id),
							'Session link copied',
							'Could not copy the link. Copy it from the address bar.',
						),
				}),
			)
		},
		ClickedOpenInNewWindow: ($) => {
			const { id } = $.props.session
			// A new window opens in this app; a copied link opens the web app, which can hand off to the desktop app.
			return $.run(
				RunSessionAction.make({
					action: () => void window.open(`${window.location.origin}/sessions/${id}`, '_blank', 'noopener'),
				}),
			)
		},
		CompletedSessionAction: ($) => $.emit(SessionRowMenuEvents.RequestedClose()),
	},
	subscriptions: ({ props }) => {
		const { session } = props
		return [
			Subscription.make(
				'can-manage',
				[session.task_id ?? null, session.resource_owner_user_id, session.created_by],
				([taskId, ownerId, createdBy]) =>
					canManageSessionStream(taskId, ownerId, createdBy).pipe(
						Stream.map((canManage) => SessionRowMenuMessage.ChangedCanManage({ canManage })),
					),
			),
			Subscription.make(
				'sharing-enabled',
				multiplayerPromptingEnabledStream().pipe(
					Stream.map((enabled) => SessionRowMenuMessage.ChangedSharingEnabled({ enabled })),
				),
			),
			Subscription.make('unread', [session.id], ([sessionId]) =>
				zustandStream(useUnreadStore, (state) => state.unreadSessionIds.has(sessionId)).pipe(
					Stream.map((unread) => SessionRowMenuMessage.ChangedUnread({ unread })),
				),
			),
		]
	},
	view: (h, model) => {
		const { anchorId, session, selected } = h.props
		const { canManage, sharingEnabled, unread } = model
		return Menu(h, {
			props: { anchorId, open: true, placement: 'below-start', width: 220 },
			onEmit: { RequestedClose: () => SessionRowMenuMessage.RequestedCloseMenu() },
			slots: {
				body: [
					canManage
						? MenuItem(h, { label: 'Rename', onSelect: SessionRowMenuMessage.ClickedRename() }).key(
								'rename',
							)
						: null,
					// The open session reads itself, so it can't be left unread.
					unread || !selected
						? MenuItem(h, {
								label: unread ? 'Mark as read' : 'Mark as unread',
								onSelect: SessionRowMenuMessage.ClickedToggleRead(),
							}).key('read')
						: null,
					canManage
						? MenuItem(h, {
								label: 'Let teammates prompt…',
								detail: sharingEnabled ? undefined : 'An admin turned this off for your organization',
								disabled: !sharingEnabled,
								onSelect: SessionRowMenuMessage.ClickedShare(),
							}).key('share')
						: null,
					canManage
						? MenuItem(h, {
								label: session.archived ? 'Unarchive' : 'Archive',
								disabled: false,
								onSelect: SessionRowMenuMessage.ClickedArchive(),
							}).key('archive')
						: null,
					MenuSeparator(h).key('separator'),
					MenuItem(h, { label: 'Copy link', onSelect: SessionRowMenuMessage.ClickedCopyLink() }).key(
						'copy-link',
					),
					MenuItem(h, {
						label: 'Open in new window',
						onSelect: SessionRowMenuMessage.ClickedOpenInNewWindow(),
					}).key('new-window'),
				],
			},
		})
	},
})

/**
 * The dialog a session row's menu asked for. Draw it only while open:
 *   SessionRowDialog(h, { dialog, session, onClose: ClosedDialog(), onToast: (text) => ToastedDialog({ text }) })
 */
export const SessionRowDialog = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly dialog: SessionDialog
		readonly session: Session
		readonly onClose: Msg
		readonly onToast: (text: string) => Msg
	},
) => {
	const { dialog, session, onClose, onToast } = input
	if (dialog === 'share') {
		return PromptAccessDialog(h, {
			props: { session },
			onEmit: { RequestedClose: () => onClose, RequestedToast: ({ text }) => onToast(text) },
		})
	}
	return TextDialog(h, {
		props: {
			title: 'Rename session',
			initialValue: sessionName(session, ''),
			submitLabel: 'Save name',
			onSave: (title) => readApi().client.sessions.update({ sessionId: session.id, title }),
		},
		onEmit: { RequestedClose: () => onClose },
	})
}

// -- An artifact row's menu --------------------------------------------------------------------------------------------

const editorLabel = (editor: string): string => {
	if (editor === 'system') {
		return 'your editor'
	}
	return EDITOR_OPTIONS.find((option) => option.value === editor)?.label ?? 'your editor'
}

// The delete and its undo, as `useArtifactDelete(artifact).remove` did them. The toasts go through Sonner, which
// `SonnerToastBridge` forwards to the minimalist toast, so they outlive the menu.
const deleteArtifact = (artifact: TaskArtifact): void => {
	const sync = readBridge(SyncBridge)
	const syncInternal = readBridge(SyncInternalBridge)
	if (sync === null || syncInternal === null) {
		throw new Error('useSync must be used within a SyncProvider')
	}
	const name = artifactName(artifact.file_name)
	const actions = createArtifactActions(
		sync.artifactsMetadataCollection,
		readApi().client,
		syncInternal.confirmTx.artifactsMetadata,
	)
	void actions.deleteArtifact({ artifactId: artifact.id }).isPersisted.promise.then(
		() =>
			toast(`Deleted ${name}`, {
				action: {
					label: 'Undo',
					onClick: () =>
						void actions
							.restoreArtifact({ artifactId: artifact.id })
							.isPersisted.promise.catch(() => toast(`Could not restore ${name}. Try again.`)),
				},
			}),
		() => toast(`Could not delete ${name}. It is back in the list.`),
	)
}

export const ArtifactRowMenuProps = Schema.Struct({
	anchorId: Schema.String,
	artifact: opaque<TaskArtifact>(),
})
export type ArtifactRowMenuProps = typeof ArtifactRowMenuProps.Type

export const ArtifactRowMenuEvents = UiSchema.TaggedEnum({ RequestedClose: {} })

export const ArtifactRowMenuMessage = UiSchema.TaggedEnum({
	ChangedContent: { content: Schema.String },
	ChangedDirectory: { directory: Schema.NullOr(Schema.String) },
	ChangedEditor: { editor: opaque<EditorType>() },
	ChangedDeleteAccess: { userId: Schema.NullOr(Schema.String), canEditTask: Schema.Boolean },
	RequestedCloseMenu: {},
	ClickedCopyContents: {},
	ClickedCopyLink: {},
	ClickedOpenInNewWindow: {},
	ClickedOpenInEditor: {},
	ClickedCopyPath: {},
	ClickedCopyRelativePath: {},
	ClickedDelete: {},
	CompletedArtifactAction: {},
})

const RunArtifactAction = Command.make(
	'app/minimalist/RunArtifactAction',
	{ args: { action: opaque<() => void>() } },
	({ action }) => Effect.sync(action).pipe(Effect.as(ArtifactRowMenuMessage.CompletedArtifactAction())),
)

// The artifact's task directory on this computer, with the path of the file inside it, when both are known.
const localPathsOf = (artifact: TaskArtifact, directory: string | null) => {
	const relative = artifact.task_slug ? `.humanlayer/tasks/${artifact.task_slug}/${artifact.file_name}` : null
	if (!directory || !relative) {
		return null
	}
	return { relative, path: `${directory.replace(/\/+$/, '')}/${relative}` }
}

/**
 * An artifact row's right-click menu: copy its text, link or path, open it in your editor when this computer has the
 * file, and delete it with an undo. Draw it only while open:
 *   ArtifactRowMenu(h, { props: { anchorId, artifact }, onEmit: { RequestedClose: ... } })
 */
export const ArtifactRowMenu = Html.component({
	name: 'ArtifactRowMenu',
	props: ArtifactRowMenuProps,
	model: Schema.Struct({
		content: Schema.String,
		directory: Schema.NullOr(Schema.String),
		editor: opaque<EditorType>(),
		userId: Schema.NullOr(Schema.String),
		canEditTask: Schema.Boolean,
	}),
	message: ArtifactRowMenuMessage,
	events: ArtifactRowMenuEvents,
	restore: false,
}).make({
	init: ({ props }) => ({
		// React's live query had the row at first render; the Menu focuses its first enabled item a frame later.
		content: isImageArtifact(props.artifact)
			? ''
			: (readBridge(SyncBridge)?.artifactsCollection.get(props.artifact.id)?.content ?? ''),
		directory: null,
		editor: useSettingsStore.getState().defaultEditor,
		userId: null,
		canEditTask: false,
	}),
	update: {
		ChangedContent: ($, { content }) => $.evolve({ content }),
		ChangedDirectory: ($, { directory }) => $.evolve({ directory }),
		ChangedEditor: ($, { editor }) => $.evolve({ editor }),
		ChangedDeleteAccess: ($, { userId, canEditTask }) => $.evolve({ userId, canEditTask }),
		RequestedCloseMenu: ($) => $.emit(ArtifactRowMenuEvents.RequestedClose()),
		ClickedCopyContents: ($) => {
			const { content } = $.model
			return $.run(
				RunArtifactAction.make({
					action: () =>
						copyText(content, 'Contents copied', 'Could not copy the contents. Open the file and copy it.'),
				}),
			)
		},
		ClickedCopyLink: ($) => {
			const { artifact } = $.props
			return $.run(
				RunArtifactAction.make({
					action: () =>
						copyText(
							getAuthenticatedArtifactUrl(artifact.task_id ?? '', artifact.id),
							'Link copied',
							'Could not copy the link. Copy it from the address bar.',
						),
				}),
			)
		},
		ClickedOpenInNewWindow: ($) => {
			const { artifact } = $.props
			return $.run(
				RunArtifactAction.make({
					action: () =>
						void window.open(
							getAuthenticatedArtifactUrl(artifact.task_id ?? '', artifact.id),
							'_blank',
							'noopener',
						),
				}),
			)
		},
		ClickedOpenInEditor: ($) => {
			const { artifact } = $.props
			const { editor, directory } = $.model
			const paths = localPathsOf(artifact, directory)
			if (!paths) {
				return $.model
			}
			const label = editorLabel(editor)
			return $.run(
				RunArtifactAction.make({
					action: () =>
						void openInEditor({ path: paths.path, editor: editor === 'system' ? null : editor }).catch(() =>
							toast(
								`Could not open ${artifactName(artifact.file_name)} in ${label}. Check that it is installed and the file still exists.`,
							),
						),
				}),
			)
		},
		ClickedCopyPath: ($) => {
			const paths = localPathsOf($.props.artifact, $.model.directory)
			if (!paths) {
				return $.model
			}
			return $.run(
				RunArtifactAction.make({
					action: () => copyText(paths.path, 'Path copied', 'Could not copy the path. Try again.'),
				}),
			)
		},
		ClickedCopyRelativePath: ($) => {
			const paths = localPathsOf($.props.artifact, $.model.directory)
			if (!paths) {
				return $.model
			}
			return $.run(
				RunArtifactAction.make({
					action: () => copyText(paths.relative, 'Path copied', 'Could not copy the path. Try again.'),
				}),
			)
		},
		ClickedDelete: ($) => {
			const { artifact } = $.props
			return $.run(RunArtifactAction.make({ action: () => deleteArtifact(artifact) }))
		},
		CompletedArtifactAction: ($) => $.emit(ArtifactRowMenuEvents.RequestedClose()),
	},
	subscriptions: ({ props }) => {
		const { artifact } = props
		return [
			Subscription.make('content', [isImageArtifact(artifact) ? null : artifact.id], ([artifactId]) =>
				artifactContentStream(artifactId).pipe(
					Stream.map((read) =>
						ArtifactRowMenuMessage.ChangedContent({ content: read.artifact?.content ?? '' }),
					),
				),
			),
			Subscription.make('directory', [artifact.task_id ?? ''], ([taskId]) =>
				localTaskArtifactDirectoryStream(taskId).pipe(
					Stream.map((directory) => ArtifactRowMenuMessage.ChangedDirectory({ directory })),
				),
			),
			Subscription.make(
				'editor',
				zustandStream(useSettingsStore, (state) => state.defaultEditor).pipe(
					Stream.map((editor) => ArtifactRowMenuMessage.ChangedEditor({ editor })),
				),
			),
			// Whether you may delete: you edit the task, or the artifact is yours.
			Subscription.make('delete-access', [artifact.task_id ?? ''], ([taskId]) =>
				taskRowStream(taskId).pipe(
					Stream.map((read) => read.data?.[0]),
					Stream.changesWith((left, right) => Object.is(left, right)),
					Stream.switchMap((task) => signedInTaskPermissionsStream(task)),
					Stream.map(({ userId, permissions }) =>
						ArtifactRowMenuMessage.ChangedDeleteAccess({
							userId: userId ?? null,
							canEditTask: permissions.canEditTask,
						}),
					),
				),
			),
		]
	},
	view: (h, model) => {
		const { anchorId, artifact } = h.props
		const { content, directory, editor, userId, canEditTask } = model
		const paths = localPathsOf(artifact, directory)
		const label = editorLabel(editor)
		const canDelete = canEditTask || artifact.resource_owner_user_id === userId
		return Menu(h, {
			props: { anchorId, open: true, placement: 'below-start', width: 240 },
			onEmit: { RequestedClose: () => ArtifactRowMenuMessage.RequestedCloseMenu() },
			slots: {
				body: [
					isImageArtifact(artifact)
						? null
						: MenuItem(h, {
								label: 'Copy contents',
								disabled: !content,
								onSelect: ArtifactRowMenuMessage.ClickedCopyContents(),
							}).key('copy-contents'),
					MenuItem(h, { label: 'Copy link', onSelect: ArtifactRowMenuMessage.ClickedCopyLink() }).key(
						'copy-link',
					),
					MenuItem(h, {
						label: 'Open in new window',
						onSelect: ArtifactRowMenuMessage.ClickedOpenInNewWindow(),
					}).key('new-window'),
					paths ? MenuSeparator(h).key('local-separator') : null,
					paths && (isElectron() || isTauri())
						? MenuItem(h, {
								label: `Open in ${label}`,
								onSelect: ArtifactRowMenuMessage.ClickedOpenInEditor(),
							}).key('open-in-editor')
						: null,
					paths
						? MenuItem(h, { label: 'Copy path', onSelect: ArtifactRowMenuMessage.ClickedCopyPath() }).key(
								'copy-path',
							)
						: null,
					paths
						? MenuItem(h, {
								label: 'Copy relative path',
								onSelect: ArtifactRowMenuMessage.ClickedCopyRelativePath(),
							}).key('copy-relative-path')
						: null,
					canDelete ? MenuSeparator(h).key('delete-separator') : null,
					canDelete
						? MenuItem(h, { label: 'Delete', onSelect: ArtifactRowMenuMessage.ClickedDelete() }).key(
								'delete',
							)
						: null,
				],
			},
		})
	},
})
