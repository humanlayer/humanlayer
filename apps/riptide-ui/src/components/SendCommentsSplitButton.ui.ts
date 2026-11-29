import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from '@humanlayer/ui/components/dropdown-menu.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema, Stream } from 'effect'
import { Check, ChevronDown, MessageSquareShare } from 'lucide'

import { hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import {
	getFormattedComments,
	getFormattedCommentsWithResolvedNote,
	resolveAllSelectedComments,
	type SelectedArtifactCommentActionsInput,
	selectedArtifactCommentActions,
} from '@/hooks/useSelectedArtifactCommentActions.ui'
import {
	selectedArtifactCommentRowsStream,
	selectedArtifactComments,
	selectedArtifactFilenameStream,
	selectedArtifactIdStream,
} from '@/hooks/useSelectedArtifactComments.ui'

const SEND_COMMENTS_MODE_KEY = 'riptide-send-comments-mode'
const SEND = 'send'
const SEND_AND_RESOLVE = 'send-and-resolve'
const DEFAULT_MODE = SEND_AND_RESOLVE

// `useLocalStorage` (@uidotdev/usehooks) keeps JSON under the key and tells every reader with a window `storage` event; so does this.
const readStoredJson = (key: string): string | null => window.localStorage.getItem(key)

const writeStoredJson = (key: string, value: unknown) => {
	const stringified = JSON.stringify(value)
	window.localStorage.setItem(key, stringified)
	window.dispatchEvent(new StorageEvent('storage', { key, newValue: stringified }))
}

const storedJsonStream = (key: string): Stream.Stream<string | null> =>
	storeStream({
		subscribe: (changed) => {
			window.addEventListener('storage', changed)
			return () => window.removeEventListener('storage', changed)
		},
		read: () => readStoredJson(key),
	})

// The hook returned whatever was stored; only the two modes mean anything, so anything else counts as neither.
const modeOf = (raw: string | null): string => {
	if (raw === null || raw === '') {
		return DEFAULT_MODE
	}
	const parsed: unknown = JSON.parse(raw)
	return typeof parsed === 'string' ? parsed : ''
}

// What `useLocalStorage` did on mount: write the default for a key nothing stored yet.
const EnsureSendCommentsMode = Command.make('app/send-comments/EnsureSendCommentsMode', { args: {} }, () =>
	Effect.sync(() => {
		if (readStoredJson(SEND_COMMENTS_MODE_KEY) === null) {
			writeStoredJson(SEND_COMMENTS_MODE_KEY, DEFAULT_MODE)
		}
	}).pipe(Effect.as(Component.noop)),
)

// `setMode(mode)`; `null` is a send that did not come from the dropdown, which leaves the mode alone.
const WriteSendCommentsMode = Command.make(
	'app/send-comments/WriteSendCommentsMode',
	{ args: { mode: Schema.NullOr(Schema.String) } },
	({ mode }) =>
		Effect.sync(() => {
			if (mode !== null) {
				writeStoredJson(SEND_COMMENTS_MODE_KEY, mode)
			}
		}).pipe(Effect.as(Component.noop)),
)

// `resolveAllComments()`.
const ResolveAllSelectedComments = Command.make(
	'app/send-comments/ResolveAllSelectedComments',
	{
		args: {
			selectedArtifactId: Schema.NullOr(Schema.String),
			artifactFilename: Schema.NullOr(Schema.String),
			rows: opaque<ReadonlyArray<ArtifactComment>>(),
			members: opaque<OrgMembersState>(),
		},
	},
	({ selectedArtifactId, artifactFilename, rows, members }) =>
		resolveAllSelectedComments({
			comments: selectedArtifactComments({ selectedArtifactId, artifactFilename, rows }),
			membersMap: members.membersMap,
		}).pipe(Effect.as(Component.noop)),
)

export const SendCommentsSplitButtonProps = Schema.Struct({
	disabled: Schema.Boolean,
	isNarrow: Schema.Boolean,
	hidden: Schema.Boolean,
	class: Schema.optional(Schema.String),
	// Current text in the editor (will be prepended to comments).
	editorText: Schema.String,
})

// `onSubmit(text)` submits the combined message; `onClearEditor()` clears the editor after it.
export const SendCommentsSplitButtonEvents = UiSchema.TaggedEnum({
	RequestedSubmit: { text: Schema.String },
	RequestedClearEditor: {},
})

const SendCommentsSplitButtonMessage = UiSchema.TaggedEnum({
	ChangedSelectedArtifactId: { selectedArtifactId: Schema.NullOr(Schema.String) },
	ChangedArtifactFilename: { artifactFilename: Schema.NullOr(Schema.String) },
	ChangedArtifactCommentRows: { rows: opaque<ReadonlyArray<ArtifactComment>>() },
	ChangedOrgMembers: { members: opaque<OrgMembersState>() },
	ChangedMode: { mode: Schema.String },
	// `remember` is true for the dropdown's items, which also made their mode the primary action.
	RequestedSend: { remember: Schema.Boolean },
	RequestedSendAndResolve: { remember: Schema.Boolean },
})
const Msg = SendCommentsSplitButtonMessage

const MENU_ITEMS = [
	{ value: SEND, label: 'Send all Comments to Agent' },
	{ value: SEND_AND_RESOLVE, label: 'Send all Comments to Agent & Resolve' },
]

interface CommentsModel {
	readonly selectedArtifactId: string | null
	readonly artifactFilename: string | null
	readonly rows: ReadonlyArray<ArtifactComment>
	readonly members: OrgMembersState
}

const inputOf = (model: CommentsModel): SelectedArtifactCommentActionsInput => ({
	comments: selectedArtifactComments({
		selectedArtifactId: model.selectedArtifactId,
		artifactFilename: model.artifactFilename,
		rows: model.rows,
	}),
	membersMap: model.members.membersMap,
})

// The editor text, then the comments.
const combined = (editorText: string, formatted: string) =>
	editorText.trim() ? `${editorText.trim()}\n\n${formatted}` : formatted

// The split button of the session composer: sends the selected artifact's unresolved comments to the agent, and
// optionally resolves them. It draws nothing while hidden or while there is nothing to send.
// Draw it as `SendCommentsSplitButton(h, { props: { disabled, isNarrow, hidden, class?, editorText }, onEmit: { RequestedSubmit, RequestedClearEditor } })`.
export const SendCommentsSplitButton = Html.component({
	name: 'SendCommentsSplitButton',
	props: SendCommentsSplitButtonProps,
	model: Schema.Struct({
		selectedArtifactId: Schema.NullOr(Schema.String),
		artifactFilename: Schema.NullOr(Schema.String),
		rows: opaque<ReadonlyArray<ArtifactComment>>(),
		members: opaque<OrgMembersState>(),
		mode: Schema.String,
	}),
	message: SendCommentsSplitButtonMessage,
	events: SendCommentsSplitButtonEvents,
	restore: false,
}).make({
	init: ($) =>
		$.set({
			selectedArtifactId: null,
			artifactFilename: null,
			rows: [],
			members: { membersMap: new Map(), isLoading: false },
			mode: modeOf(readStoredJson(SEND_COMMENTS_MODE_KEY)),
		}).run(EnsureSendCommentsMode.make({})),
	update: {
		ChangedSelectedArtifactId: ($, { selectedArtifactId }) => $.evolve({ selectedArtifactId }),
		ChangedArtifactFilename: ($, { artifactFilename }) => $.evolve({ artifactFilename }),
		ChangedArtifactCommentRows: ($, { rows }) => $.evolve({ rows }),
		ChangedOrgMembers: ($, { members }) => $.evolve({ members }),
		ChangedMode: ($, { mode }) => $.evolve({ mode }),
		// `handleSendComments`.
		RequestedSend: ($, { remember }) => {
			const formatted = getFormattedComments(inputOf($.model))
			const step = $.evolve({ mode: remember ? SEND : $.model.mode }).run(
				WriteSendCommentsMode.make({ mode: remember ? SEND : null }),
			)
			if (!formatted) {
				return step
			}
			return step.emit(
				SendCommentsSplitButtonEvents.RequestedSubmit({ text: combined($.props.editorText, formatted) }),
				SendCommentsSplitButtonEvents.RequestedClearEditor(),
			)
		},
		// `handleSendAndResolve`.
		RequestedSendAndResolve: ($, { remember }) => {
			const formatted = getFormattedCommentsWithResolvedNote(inputOf($.model))
			const step = $.evolve({ mode: remember ? SEND_AND_RESOLVE : $.model.mode }).run(
				WriteSendCommentsMode.make({ mode: remember ? SEND_AND_RESOLVE : null }),
			)
			if (!formatted) {
				return step
			}
			return step
				.emit(
					SendCommentsSplitButtonEvents.RequestedSubmit({ text: combined($.props.editorText, formatted) }),
					SendCommentsSplitButtonEvents.RequestedClearEditor(),
				)
				.run(
					ResolveAllSelectedComments.make({
						selectedArtifactId: $.model.selectedArtifactId,
						artifactFilename: $.model.artifactFilename,
						rows: $.model.rows,
						members: $.model.members,
					}),
				)
		},
	},
	subscriptions: ({ props, model }) => {
		const actions = selectedArtifactCommentActions(inputOf(model))
		// `enabled` of the hook's `useHotkeys`.
		const shortcutEnabled = !props.hidden && !props.disabled && actions.canSendAll && actions.unresolvedCount > 0
		return [
			Subscription.make(
				'selected-artifact-id',
				selectedArtifactIdStream().pipe(
					Stream.map((selectedArtifactId) => Msg.ChangedSelectedArtifactId({ selectedArtifactId })),
				),
			),
			Subscription.make('selected-artifact-filename', [model.selectedArtifactId], ([selectedArtifactId]) =>
				selectedArtifactFilenameStream(selectedArtifactId).pipe(
					Stream.map((artifactFilename) => Msg.ChangedArtifactFilename({ artifactFilename })),
				),
			),
			Subscription.make('selected-artifact-comments', [model.selectedArtifactId], ([selectedArtifactId]) =>
				selectedArtifactCommentRowsStream(selectedArtifactId).pipe(
					Stream.map((rows) => Msg.ChangedArtifactCommentRows({ rows })),
				),
			),
			Subscription.make(
				'org-members',
				orgMembersStream().pipe(Stream.map((members) => Msg.ChangedOrgMembers({ members }))),
			),
			Subscription.make(
				'send-comments-mode',
				storedJsonStream(SEND_COMMENTS_MODE_KEY).pipe(
					Stream.map((raw) => Msg.ChangedMode({ mode: modeOf(raw) })),
				),
			),
			// The primary action is the stored mode's: ⌥+C runs it.
			shortcutEnabled &&
				Subscription.make('send-shortcut', [model.mode === SEND], ([sendOnly]) =>
					hotkeyStream('alt+c', { scopes: [HOTKEY_SCOPES.SESSION_DETAIL], preventDefault: true }).pipe(
						Stream.map(() =>
							sendOnly
								? Msg.RequestedSend({ remember: false })
								: Msg.RequestedSendAndResolve({ remember: false }),
						),
					),
				),
		]
	},
	view: (h, model) => {
		const { disabled, isNarrow, hidden } = h.props
		const { unresolvedCount, canSendAll } = selectedArtifactCommentActions(inputOf(model))
		if (hidden || unresolvedCount === 0 || !canSendAll) {
			return h.text('')
		}
		const primaryLabel = 'Send Comments'
		const primaryMessage =
			model.mode === SEND
				? Msg.RequestedSend({ remember: false })
				: Msg.RequestedSendAndResolve({ remember: false })

		return DropdownMenu(h, {
			props: { items: MENU_ITEMS, align: 'end' },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => undefined,
				Picked: ({ value }) => {
					if (value === SEND) {
						return Msg.RequestedSend({ remember: true })
					}
					return value === SEND_AND_RESOLVE ? Msg.RequestedSendAndResolve({ remember: true }) : undefined
				},
			},
			view: (menu) =>
				h.div
					.attrs({ role: 'group', 'aria-label': 'Send comments actions' })
					.class(cn('flex items-stretch', h.props.class))
					.children(
						Button(h, { variant: 'default', class: 'h-auto py-0.5 px-2 text-xs' })
							.disabled(disabled)
							.on('click', primaryMessage)
							.attr(
								'aria-label',
								`${primaryLabel}: ${unresolvedCount} unresolved ${unresolvedCount === 1 ? 'comment' : 'comments'}`,
							)
							.children(
								Icon(h, 'MessageSquareShare', MessageSquareShare, {
									class: cn('h-3 w-3', !isNarrow && 'mr-1'),
								}),
								!isNarrow && [
									primaryLabel,
									h.span.class('ml-1 opacity-70').children(`(${unresolvedCount})`),
								],
								!isNarrow && KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('⌥+C'),
							),
						DropdownMenuContent(h, menu, {
							class: 'min-w-[260px]',
							children: MENU_ITEMS.map((item) =>
								DropdownMenuItem(h, menu, {
									value: item.value,
									class: 'flex items-center justify-between focus:[&_svg]:!text-background',
									children: [
										h.div.class('flex items-center gap-2').children(
											Icon(h, 'MessageSquareShare', MessageSquareShare, {
												class: 'h-3.5 w-3.5',
											}),
											h.span.children(item.label),
										),
										model.mode === item.value &&
											Icon(h, 'Check', Check, { class: 'h-3.5 w-3.5 text-muted-foreground' }),
									],
								}).key(item.value),
							),
						}),
						DropdownMenuTrigger(
							menu,
							Button(h, { variant: 'default', class: 'h-auto py-0.5 px-1.5 text-xs border-l-0' })
								.disabled(disabled)
								.attr('aria-label', 'More send comments options'),
							{ disabled },
						).children(Icon(h, 'ChevronDown', ChevronDown, { class: 'h-3 w-3' })),
					),
		})
	},
})
