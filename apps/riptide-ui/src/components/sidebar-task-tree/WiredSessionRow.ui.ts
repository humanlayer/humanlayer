import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { SessionRow } from '@humanlayer/ui/components/sidebar/SessionRow.ui'
import type { SidebarSession } from '@humanlayer/ui/components/sidebar/types'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { focusMainAndReleaseSpatialDomFocus } from '@/components/keyboard-focus-transfer'
import { RenameSessionDialog } from '@/components/RenameSessionDialog.ui'
import { AuthBridge, RouterBridge } from '@/effect-ui/bridge-keys'
import { navigate, routerStateStream } from '@/effect-ui/router.ui'
import type { CommandPaletteAction } from '@/hooks/stores/commandPaletteStore'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { useSidebarStore } from '@/hooks/stores/sidebarStore'
import { isColocatedHost, localHostIdStream, readLocalHostIdState } from '@/hooks/use-colocated.ui'
import { archiveSessionAction } from '@/hooks/useArchiveActions.ui'
import { commandPaletteSelectionStream } from '@/hooks/useCommandPaletteAction.ui'
import { sessionActions } from '@/hooks/useSessionActions.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'
import { copySessionDeepLink } from '@/utils/sharing-links'

type PaletteIcon = NonNullable<CommandPaletteAction['icon']>

export const WiredSessionRowProps = Schema.Struct({
	session: opaque<SidebarSession>(),
	taskId: Schema.optional(Schema.String),
	projectTree: Schema.optional(Schema.Boolean),
	// The palette's `icon` is a React component until the palette is ported: the caller passes the Archive icon in.
	paletteIcon: Schema.optional(opaque<PaletteIcon>()),
})

const WiredSessionRowMessage = UiSchema.TaggedEnum({
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedUserInfo: { user: opaque<UserInfoState>() },
	ChangedRouteSessionId: { sessionId: Schema.NullOr(Schema.String) },
	ChangedFocused: { isFocused: Schema.Boolean },
	ChangedLocalHostId: { localHostId: Schema.NullOr(Schema.String) },
	SelectedArchivePaletteAction: {},
	SelectedSessionRow: {},
	RenamedSessionRow: {},
	CopiedSessionRowDeepLink: {},
	ArchivedSessionRow: {},
	SavedRenameSessionDialog: { sessionId: Schema.String, name: Schema.String },
	RequestedCloseRenameSessionDialog: {},
})

const noUser: UserInfoState = {
	dbOrganizationId: undefined,
	userId: undefined,
	commitTrackingEnabled: false,
	prTrackingEnabled: false,
	isLoading: true,
}

type FocusedSidebarItem = ReturnType<typeof useFocusStore.getState>['focusedSidebarItem']

// A task's session row is focused as a `session` of that task, a standalone one as a `standalone-session`.
const isFocusedIn = (focused: FocusedSidebarItem, sessionId: string, taskId: string | null): boolean => {
	if (taskId !== null) {
		return focused?.type === 'session' && focused.id === sessionId && focused.taskId === taskId
	}
	return focused?.type === 'standalone-session' && focused.id === sessionId
}

const userIdNow = (): string | null => (hasBridge(AuthBridge) ? (readBridge(AuthBridge).user?.id ?? null) : null)

const SelectSession = Command.make(
	'app/sidebar-task-tree/SelectSessionRow',
	{ args: { sessionId: Schema.String, taskId: Schema.NullOr(Schema.String) } },
	({ sessionId, taskId }) =>
		Effect.sync(() => {
			if (taskId !== null) {
				useSidebarStore.getState().expandTask(taskId)
			}
		}).pipe(
			Effect.andThen(navigate({ to: '/sessions/$sessionId', params: { sessionId } })),
			Effect.andThen(Effect.sync(() => focusMainAndReleaseSpatialDomFocus())),
			Effect.as(Component.noop),
		),
)

const CopySessionDeepLink = Command.make(
	'app/sidebar-task-tree/CopySessionRowDeepLink',
	{ args: { sessionId: Schema.String } },
	({ sessionId }) =>
		Effect.tryPromise(() => copySessionDeepLink(sessionId)).pipe(Effect.ignore, Effect.as(Component.noop)),
)

// Archive the session, then leave its page when it was the open one: back to its task, or to the list.
const ArchiveSession = Command.make(
	'app/sidebar-task-tree/ArchiveSessionRow',
	{
		args: {
			user: opaque<UserInfoState>(),
			sessionId: Schema.String,
			name: Schema.String,
			ownerUserId: Schema.NullOr(Schema.String),
			isSelected: Schema.Boolean,
			taskId: Schema.NullOr(Schema.String),
		},
	},
	({ user, sessionId, name, ownerUserId, isSelected, taskId }) =>
		archiveSessionAction(user, { id: sessionId, name, ownerUserId }).pipe(
			Effect.flatMap((archived) => {
				if (!archived || !isSelected) {
					return Effect.void
				}
				return taskId === null
					? navigate({ to: '/sessions' })
					: navigate({ to: '/tasks/$taskId', params: { taskId } })
			}),
			Effect.as(Component.noop),
		),
)

const SaveSessionName = Command.make(
	'app/sidebar-task-tree/SaveSessionRowName',
	{ args: { user: opaque<UserInfoState>(), sessionId: Schema.String, name: Schema.String } },
	({ user, sessionId, name }) =>
		Effect.sync(() => {
			const transaction = sessionActions(user).updateSessionTitle({ sessionId, title: name })
			void transaction.isPersisted.promise.catch(() => {
				toast.error('Failed to update session name')
			})
		}).pipe(Effect.as(Component.noop)),
)

const WiredSessionRowModel = Schema.Struct({
	userId: Schema.NullOr(Schema.String),
	user: opaque<UserInfoState>(),
	routeSessionId: Schema.NullOr(Schema.String),
	isFocused: Schema.Boolean,
	localHostId: Schema.NullOr(Schema.String),
	renameOpen: Schema.Boolean,
})

const WiredSessionRowDef = Html.component({
	name: 'WiredSessionRow',
	props: WiredSessionRowProps,
	model: WiredSessionRowModel,
	message: WiredSessionRowMessage,
	restore: false,
})

const SESSION_ROUTE_ID = '/_app/sessions/$sessionId'

// `useMatch({ from: '/_app/sessions/$sessionId', shouldThrow: false })`: the match of exactly that route id.
const sessionIdOfMatches = (
	matches: ReadonlyArray<{ readonly routeId: string; readonly params: unknown }>,
): string | null => {
	// SAFETY: route params are strings.
	const params = matches.find((match) => match.routeId === SESSION_ROUTE_ID)?.params as
		| Readonly<Record<string, string>>
		| undefined
	return params?.sessionId ?? null
}

const routeSessionIdNow = (): string | null => {
	if (!hasBridge(RouterBridge)) {
		return null
	}
	return sessionIdOfMatches(readBridge(RouterBridge).state.matches)
}

const archiveCommandOf = ($: {
	readonly model: typeof WiredSessionRowModel.Type
	readonly props: typeof WiredSessionRowProps.Type
}) => {
	const { session, taskId } = $.props
	return ArchiveSession.make({
		user: $.model.user,
		sessionId: session.id,
		name: session.name,
		ownerUserId: session.ownerUserId ?? null,
		isSelected: $.model.routeSessionId === session.id,
		taskId: taskId ?? null,
	})
}

const canArchiveOf = (model: { readonly userId: string | null }, session: SidebarSession): boolean =>
	Boolean(model.userId && session.ownerUserId === model.userId)

/**
 * A session row of the sidebar tree: it follows the open route and the keyboard focus, archives, renames, copies the deep
 * link and opens the session. React drew a fragment of the row, the rename dialog and (while the row is focused and its
 * owner is the user) the Archive palette action: the one `contents` box encloses the row and the dialog's top-layer popup.
 * Draw it as `WiredSessionRow(h, { key: session.id, props: { session, taskId?, projectTree?, paletteIcon? } })`.
 */
export const WiredSessionRow = WiredSessionRowDef.make({
	init: ({ props }) => ({
		userId: userIdNow(),
		user: noUser,
		routeSessionId: routeSessionIdNow(),
		isFocused: isFocusedIn(useFocusStore.getState().focusedSidebarItem, props.session.id, props.taskId ?? null),
		localHostId: readLocalHostIdState().localHostId,
		renameOpen: false,
	}),
	update: {
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedUserInfo: ($, { user }) => $.evolve({ user }),
		ChangedRouteSessionId: ($, { sessionId }) => $.evolve({ routeSessionId: sessionId }),
		ChangedFocused: ($, { isFocused }) => $.evolve({ isFocused }),
		ChangedLocalHostId: ($, { localHostId }) => $.evolve({ localHostId }),
		SelectedArchivePaletteAction: ($) => $.run(archiveCommandOf($)),
		SelectedSessionRow: ($) =>
			$.run(SelectSession.make({ sessionId: $.props.session.id, taskId: $.props.taskId ?? null })),
		RenamedSessionRow: ($) => $.evolve({ renameOpen: true }),
		CopiedSessionRowDeepLink: ($) => $.run(CopySessionDeepLink.make({ sessionId: $.props.session.id })),
		ArchivedSessionRow: ($) => $.run(archiveCommandOf($)),
		SavedRenameSessionDialog: ($, { sessionId, name }) =>
			$.run(SaveSessionName.make({ user: $.model.user, sessionId, name })),
		RequestedCloseRenameSessionDialog: ($) => $.evolve({ renameOpen: false }),
	},
	subscriptions: ({ props, model }) => [
		Subscription.make(
			'user-id',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ user }) => user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => WiredSessionRowMessage.ChangedUserId({ userId })),
			),
		),
		Subscription.make(
			'user-info',
			userInfoStream().pipe(Stream.map((user) => WiredSessionRowMessage.ChangedUserInfo({ user }))),
		),
		Subscription.make(
			'route-session-id',
			routerStateStream((state) => sessionIdOfMatches(state.matches)).pipe(
				Stream.map((sessionId) => WiredSessionRowMessage.ChangedRouteSessionId({ sessionId })),
			),
		),
		Subscription.make('focused', [props.session.id, props.taskId ?? null], ([sessionId, taskId]) =>
			zustandStream(useFocusStore, (state) => isFocusedIn(state.focusedSidebarItem, sessionId, taskId)).pipe(
				Stream.map((isFocused) => WiredSessionRowMessage.ChangedFocused({ isFocused })),
			),
		),
		Subscription.make(
			'local-host-id',
			localHostIdStream().pipe(
				Stream.map((localHostId) => WiredSessionRowMessage.ChangedLocalHostId({ localHostId })),
			),
		),
		model.isFocused &&
			canArchiveOf(model, props.session) &&
			Subscription.make(
				'palette-archive-session',
				commandPaletteSelectionStream(
					{ id: 'archive-session', label: 'Archive Session', icon: props.paletteIcon, shortcut: 'E' },
					() => WiredSessionRowMessage.SelectedArchivePaletteAction(),
				),
			),
	],
	view: (h, model) => {
		const { session, taskId, projectTree = false } = h.props
		const isColocated = isColocatedHost(model.localHostId, session.hostId)
		return h.div.class('contents').children(
			SessionRow(h, {
				props: {
					session,
					isSelected: model.routeSessionId === session.id,
					isFocused: model.isFocused,
					nested: Boolean(taskId),
					projectTree,
					// `localHostId` is null outside the desktop app (and before it resolves), which suppresses the remote-host icon there.
					showHostIndicator: Boolean(model.localHostId) && !isColocated,
					canArchive: canArchiveOf(model, session),
				},
				onEmit: {
					Selected: () => WiredSessionRowMessage.SelectedSessionRow(),
					Renamed: () => WiredSessionRowMessage.RenamedSessionRow(),
					CopiedDeepLink: () => WiredSessionRowMessage.CopiedSessionRowDeepLink(),
					Archived: () => WiredSessionRowMessage.ArchivedSessionRow(),
				},
			}),
			RenameSessionDialog(h, {
				props: { sessionId: session.id, currentName: session.name, isOpen: model.renameOpen },
				onEmit: {
					Saved: ({ sessionId, name }) =>
						WiredSessionRowMessage.SavedRenameSessionDialog({ sessionId, name }),
					RequestedClose: () => WiredSessionRowMessage.RequestedCloseRenameSessionDialog(),
				},
			}),
		)
	},
})
