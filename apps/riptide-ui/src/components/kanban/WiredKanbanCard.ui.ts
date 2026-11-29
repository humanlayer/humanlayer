import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { KanbanCardModel, KanbanCommenter } from '@humanlayer/ui/components/kanban'
import { KanbanCard } from '@humanlayer/ui/components/kanban/KanbanBoard.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { and, eq, type InitialQueryBuilder, type QueryBuilder } from '@tanstack/db'
import { Effect, Queue, Schema, Stream } from 'effect'

import type { SyncContextValue } from '@/components/providers/SyncProvider'
import { type LiveQueryRead, noLiveQueryRead, syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { navigate } from '@/effect-ui/router.ui'
import { useKanbanFocusStore } from '@/hooks/stores/kanbanFocusStore'
import { type CommandPaletteAction, registerOrUpdate, unregister } from '@/hooks/useCommandPaletteAction'
import { keybindingDisplaysStream, readKeybindingDisplays } from '@/hooks/useKeybindingDisplays.ui'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { hotkeysCatalog, type KeybindingDisplays, type ShortcutDisplay } from '@/hotkeysCatalog'
import { summarizeTaskComments } from '@/lib/kanban/summarizeTaskComments'
import { copyTaskDeepLink } from '@/utils/sharing-links'

const commentsQuery = (q: InitialQueryBuilder, sync: SyncContextValue, taskId: string) =>
	q
		.from({ comments: sync.artifactCommentsCollection })
		.where(({ comments }) =>
			and(eq(comments.task_id, taskId), eq(comments.is_deleted, false), eq(comments.is_resolved, false)),
		)
		.select(({ comments }) => ({
			id: comments.id,
			created_by_user_id: comments.created_by_user_id,
			reply_to_comment_id: comments.reply_to_comment_id,
		}))

type ContextOf<Q> = Q extends QueryBuilder<infer C> ? C : never
type CommentsContext = ContextOf<ReturnType<typeof commentsQuery>>
type CommentsRead = LiveQueryRead<CommentsContext>

// The palette's `icon` is a React component until the palette is ported: the React adapter passes them in.
type PaletteIcon = CommandPaletteAction['icon']
export interface WiredKanbanCardPaletteIcons {
	readonly archive: PaletteIcon
	readonly rename: PaletteIcon
	readonly link: PaletteIcon
}

export const WiredKanbanCardProps = Schema.Struct({
	card: opaque<KanbanCardModel>(),
	// The React handler props: their presence, owner-gated by the board. The handlers themselves are the parent's: see the events.
	canArchive: Schema.Boolean,
	canRename: Schema.Boolean,
	canForceArchive: Schema.Boolean,
	canForceRename: Schema.Boolean,
	paletteIcons: Schema.optional(opaque<WiredKanbanCardPaletteIcons>()),
})

// `onArchiveTask`, `onRenameTask`, `onForceArchiveTask` and `onForceRenameTask`, each called with the card's id.
export const WiredKanbanCardEvents = UiSchema.TaggedEnum({
	RequestedArchiveTask: { taskId: Schema.String },
	RequestedRenameTask: { taskId: Schema.String },
	RequestedForceArchiveTask: { taskId: Schema.String },
	RequestedForceRenameTask: { taskId: Schema.String },
})

const WiredKanbanCardMessage = UiSchema.TaggedEnum({
	ChangedFocus: { isFocused: Schema.Boolean },
	ChangedKeybindingDisplays: { displays: opaque<KeybindingDisplays>() },
	ChangedOrgMembers: { members: opaque<OrgMembersState>() },
	ChangedComments: { read: opaque<CommentsRead>() },
	RequestedArchive: {},
	RequestedRename: {},
	RequestedForceArchive: {},
	RequestedForceRename: {},
	RequestedCopyUrl: {},
	RequestedCreateSession: {},
	EnteredCard: {},
	ClickedCard: {},
})

type CardMessage = typeof WiredKanbanCardMessage.Type

const CopyTaskUrl = Command.make('app/kanban/CopyTaskUrl', { args: { taskId: Schema.String } }, ({ taskId }) =>
	Effect.promise(() => copyTaskDeepLink(taskId)).pipe(Effect.as(Component.noop)),
)

const CreateSession = Command.make('app/kanban/CreateSession', { args: { taskId: Schema.String } }, ({ taskId }) =>
	navigate({ to: '/sessions/draft', search: { taskId } }).pipe(Effect.as(Component.noop)),
)

// Only follow the mouse once the pointer has actually moved (focusSource flipped to 'mouse' by the board's mousemove
// handler), so keyboard navigation isn't stolen by an incidental hover on mount/scroll.
const FollowMouse = Command.make('app/kanban/FollowMouse', { args: { taskId: Schema.String } }, ({ taskId }) =>
	Effect.sync(() => {
		if (useKanbanFocusStore.getState().focusSource === 'mouse') {
			useKanbanFocusStore.getState().setFocusedTaskId(taskId, 'mouse')
		}
	}).pipe(Effect.as(Component.noop)),
)

// Remember the card we left from so returning to the board restores focus to it (ENG-2749). Drafts open the new-task
// form (same route the task table uses); launched tasks open their detail page.
const OpenCard = Command.make(
	'app/kanban/OpenCard',
	{ args: { taskId: Schema.String, isDraft: Schema.Boolean } },
	({ taskId, isDraft }) =>
		Effect.sync(() => {
			useKanbanFocusStore.getState().setFocusedTaskId(taskId, 'keyboard')
		}).pipe(
			Effect.andThen(
				isDraft
					? navigate({ to: '/tasks/new', search: { draftId: taskId } })
					: navigate({ to: '/tasks/$taskId', params: { taskId } }),
			),
			Effect.as(Component.noop),
		),
)

interface PaletteSpec {
	readonly id: string
	readonly label: string
	readonly icon: keyof WiredKanbanCardPaletteIcons
	readonly shortcut: ShortcutDisplay
	readonly enabled: boolean
	readonly message: CardMessage
}

// The actions the card registers while it is the focused one, in the order the hooks ran.
const paletteSpecs = (
	props: typeof WiredKanbanCardProps.Type,
	model: { readonly isFocused: boolean; readonly displays: KeybindingDisplays },
): readonly PaletteSpec[] => {
	const { isFocused, displays } = model
	return [
		{
			id: 'archive-task',
			label: 'Archive Task',
			icon: 'archive',
			shortcut: displays.archive,
			enabled: isFocused && props.canArchive,
			message: WiredKanbanCardMessage.RequestedArchive(),
		},
		{
			id: 'force-archive-task',
			label: 'Archive Task',
			icon: 'archive',
			shortcut: displays.archive,
			enabled: isFocused && props.canForceArchive,
			message: WiredKanbanCardMessage.RequestedForceArchive(),
		},
		{
			id: 'force-rename-task',
			label: 'Rename Task',
			icon: 'rename',
			shortcut: hotkeysCatalog.global.shortcuts.renameFocused.display,
			enabled: isFocused && props.canForceRename,
			message: WiredKanbanCardMessage.RequestedForceRename(),
		},
		{
			id: 'rename-task',
			label: 'Rename Task',
			icon: 'rename',
			shortcut: hotkeysCatalog.global.shortcuts.renameFocused.display,
			enabled: isFocused && props.canRename,
			message: WiredKanbanCardMessage.RequestedRename(),
		},
		{
			id: 'copy-task-url',
			label: 'Copy Task URL',
			icon: 'link',
			shortcut: hotkeysCatalog.global.shortcuts.copyPrimaryUrl.display,
			enabled: isFocused && !props.card.isDraft,
			message: WiredKanbanCardMessage.RequestedCopyUrl(),
		},
	]
}

// `useCommandPaletteAction(action)`: registered for as long as the Subscription is declared (its key holds the shortcut,
// the one thing that changes), and picking it sends the card the message that the context-menu item sends.
const paletteActionStream = (spec: PaletteSpec, icon: PaletteIcon): Stream.Stream<CardMessage> =>
	Stream.callback<CardMessage>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const token = Symbol(spec.id)
				registerOrUpdate(token, {
					id: spec.id,
					label: spec.label,
					icon,
					shortcut: spec.shortcut,
					enabled: true,
					onSelect: () => {
						Queue.offerUnsafe(queue, spec.message)
					},
				})
				return () => unregister(token, spec.id)
			}),
			(stop) => Effect.sync(stop),
		),
	)

// Deliberate per-card wired boundary.
//
// Runs its own live query for this task's unresolved artifact comments (keyed by `task_id`) so that comment churn (add /
// resolve / delete / reply) re-renders only the affected card rather than forcing the board/columns to re-derive. The
// board, columns, and presentational `KanbanCard` stay pure.
//
// Draw it as `WiredKanbanCard(h, { key: card.id, props: { card, canArchive, canRename, canForceArchive, canForceRename, paletteIcons? }, onEmit: { RequestedArchiveTask, RequestedRenameTask, RequestedForceArchiveTask, RequestedForceRenameTask } })`.
export const WiredKanbanCard = Html.component({
	name: 'WiredKanbanCard',
	props: WiredKanbanCardProps,
	model: Schema.Struct({
		isFocused: Schema.Boolean,
		displays: opaque<KeybindingDisplays>(),
		members: opaque<OrgMembersState>(),
		comments: opaque<CommentsRead>(),
	}),
	message: WiredKanbanCardMessage,
	events: WiredKanbanCardEvents,
}).make({
	init: ({ props }) => ({
		isFocused: useKanbanFocusStore.getState().focusedTaskId === props.card.id,
		displays: readKeybindingDisplays(),
		members: { membersMap: new Map(), isLoading: true },
		comments: noLiveQueryRead<CommentsContext>(),
	}),
	update: {
		ChangedFocus: ($, { isFocused }) => $.evolve({ isFocused }),
		ChangedKeybindingDisplays: ($, { displays }) => $.evolve({ displays }),
		ChangedOrgMembers: ($, { members }) => $.evolve({ members }),
		ChangedComments: ($, { read }) => $.evolve({ comments: read }),
		RequestedArchive: ($) => $.emit(WiredKanbanCardEvents.RequestedArchiveTask({ taskId: $.props.card.id })),
		RequestedRename: ($) => $.emit(WiredKanbanCardEvents.RequestedRenameTask({ taskId: $.props.card.id })),
		RequestedForceArchive: ($) =>
			$.emit(WiredKanbanCardEvents.RequestedForceArchiveTask({ taskId: $.props.card.id })),
		RequestedForceRename: ($) =>
			$.emit(WiredKanbanCardEvents.RequestedForceRenameTask({ taskId: $.props.card.id })),
		RequestedCopyUrl: ($) => $.run(CopyTaskUrl.make({ taskId: $.props.card.id })),
		RequestedCreateSession: ($) => $.run(CreateSession.make({ taskId: $.props.card.id })),
		EnteredCard: ($) => $.run(FollowMouse.make({ taskId: $.props.card.id })),
		ClickedCard: ($) => $.run(OpenCard.make({ taskId: $.props.card.id, isDraft: $.props.card.isDraft === true })),
	},
	subscriptions: ({ model, props }) => [
		// Per-card boolean selector: a focus change re-renders only the previously- and newly-focused cards.
		Subscription.make('focused', [props.card.id], ([taskId]) =>
			zustandStream(useKanbanFocusStore, (state) => state.focusedTaskId === taskId).pipe(
				Stream.map((isFocused) => WiredKanbanCardMessage.ChangedFocus({ isFocused })),
			),
		),
		Subscription.make(
			'keybinding-displays',
			keybindingDisplaysStream().pipe(
				Stream.map((displays) => WiredKanbanCardMessage.ChangedKeybindingDisplays({ displays })),
			),
		),
		Subscription.make(
			'org-members',
			orgMembersStream().pipe(Stream.map((members) => WiredKanbanCardMessage.ChangedOrgMembers({ members }))),
		),
		// Scoped to this card's task; the board-level query never touches comments, so these rows changing re-renders only this card.
		Subscription.make('comments', [props.card.id], ([taskId]) =>
			syncLiveQueryStream((q, sync) => commentsQuery(q, sync, taskId)).pipe(
				Stream.map((read) => WiredKanbanCardMessage.ChangedComments({ read })),
			),
		),
		...paletteSpecs(props, model).map(
			(spec) =>
				spec.enabled &&
				Subscription.make(`palette:${spec.id}`, [JSON.stringify(spec.shortcut)], () =>
					paletteActionStream(spec, props.paletteIcons?.[spec.icon]),
				),
		),
	],
	view: (h, model) => {
		const { card, canArchive, canRename, canForceArchive, canForceRename } = h.props
		const summary = summarizeTaskComments(
			(model.comments.data ?? []).map((row) => ({
				id: row.id,
				created_by_user_id: row.created_by_user_id,
				reply_to_comment_id: row.reply_to_comment_id,
			})),
		)
		const commenters: KanbanCommenter[] = summary.participantIds.map((userId) => {
			const member = model.members.membersMap.get(userId)
			const displayName = member
				? [member.firstName, member.lastName].filter(Boolean).join(' ') || member.email
				: userId
			return { name: displayName, avatarUrl: member?.profilePictureUrl ?? '' }
		})
		const cardWithComments: KanbanCardModel = { ...card, commentCount: summary.count, commenters }

		return KanbanCard(h, {
			card: cardWithComments,
			isFocused: model.isFocused,
			onCreateSession: card.isDraft ? null : () => WiredKanbanCardMessage.RequestedCreateSession(),
			// Right-click "Archive" menu: the same owner-gated handler the palette action and `e` hotkey use.
			onArchiveTask: canArchive ? () => WiredKanbanCardMessage.RequestedArchive() : undefined,
			onRenameTask: canRename ? () => WiredKanbanCardMessage.RequestedRename() : undefined,
			onForceArchiveTask: canForceArchive ? () => WiredKanbanCardMessage.RequestedForceArchive() : null,
			onForceRenameTask: canForceRename ? () => WiredKanbanCardMessage.RequestedForceRename() : null,
			// Not wired for drafts, which have no `/tasks/$taskId` route until launched.
			onCopyTaskUrl: card.isDraft ? undefined : () => WiredKanbanCardMessage.RequestedCopyUrl(),
			onMouseEnter: WiredKanbanCardMessage.EnteredCard(),
			onClick: WiredKanbanCardMessage.ClickedCard(),
		})
	},
})
