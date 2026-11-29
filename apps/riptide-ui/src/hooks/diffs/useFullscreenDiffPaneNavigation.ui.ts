import { Component, Mount } from '@effect/ui'
import type { DiffFileTreeAction } from '@humanlayer/ui/components/diff-review/DiffFileTree.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'

import { type AppHotkeyOptions, appHotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

import { focusRelative, focusThreadRelative, type FullscreenDiffPane } from './useFullscreenDiffPaneNavigation'

// `useFullscreenDiffPaneNavigation({ enabled, owner, setOwner, commentsOpen, openComments, editorPaneRef })` as pieces.
// The owner, `commentsOpen` and the tree command counter live in the consumer's Model; `setOwner` is its message.
//
//   init:   `panes: createFullscreenPanes()` (opaque, never changes)
//   view:   each pane element takes one mount: `node.onMount(TrackFullscreenPane({ panes, pane: 'comments' }))`; the tree pane's
//           node is the one `treePane` names, the editor's `editor`. (`own(pane)` is just the message that sets the owner.)
//   hotkeys, only while `enabled`:
//           Subscription.make('fullscreen-pane-hotkeys', [owner], ([owner]) =>
//             fullscreenPaneHotkeyStream(owner).pipe(Stream.map((request) => Message.RequestedPaneNavigation({ request }))))
//   update: on a request, `fullscreenPaneMove(owner, request)` is the pane to focus (or null), `fullscreenTreeAction(request)` the
//           `DiffFileTree` `command` to set (ids must grow), `fullscreenCommentsStep(request)` the comment step to run with
//           `stepFullscreenComments(panes, step)`. `OpenedFocusedFile` from the tree (what `openFocusedFile() === true` was)
//           moves to the editor.
//   focusPane(next): set the owner, `fullscreenPaneFocusPlan(next, commentsOpen)` says whether to open the comments and whether the
//           tree takes `focusFirst`; then run `focusFullscreenPane(panes, next, commentsOpen)`.

export const FullscreenPaneRequest = Schema.Literals([
	'focusPreviousPane',
	'focusNextPane',
	'focusNextTreeItem',
	'focusPreviousTreeItem',
	'focusNextTreeDirectory',
	'focusPreviousTreeDirectory',
	'collapseTreeItem',
	'expandTreeItem',
	'focusFirstTreeItem',
	'focusLastTreeItem',
	'openTreeFile',
	'focusNextComment',
	'focusPreviousComment',
	'focusNextThread',
	'focusPreviousThread',
])
export type FullscreenPaneRequest = typeof FullscreenPaneRequest.Type

type PaneKey = 'treePane' | 'editorPane' | 'commentsPane'

// The panes' nodes and the "focus the comments when they mount" flag the hook kept in refs. One per hook instance.
export interface FullscreenPanes {
	readonly nodes: Map<PaneKey, HTMLElement>
	pendingCommentsFocus: boolean
}

export const createFullscreenPanes = (): FullscreenPanes => ({ nodes: new Map(), pendingCommentsFocus: false })

export const FullscreenPanesSchema = opaque<FullscreenPanes>()

const PANE_KEYS = new Map<FullscreenDiffPane, PaneKey>([
	['tree', 'treePane'],
	['editor', 'editorPane'],
	['comments', 'commentsPane'],
])

// The ref callback of each pane. The comments pane also takes the focus a `focusPane('comments')` asked for before it existed.
export const TrackFullscreenPane = Mount.make(
	'TrackFullscreenPane',
	{ args: { panes: FullscreenPanesSchema, pane: Schema.Literals(['tree', 'editor', 'comments']) } },
	(node: HTMLElement, { panes, pane }) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const key = PANE_KEYS.get(pane)
				if (key === undefined) {
					return
				}
				panes.nodes.set(key, node)
				if (pane === 'comments' && panes.pendingCommentsFocus) {
					panes.pendingCommentsFocus = false
					node.focus({ preventScroll: true })
					focusRelative(node, 1)
				}
			}),
			() =>
				Effect.sync(() => {
					const key = PANE_KEYS.get(pane)
					if (key !== undefined && panes.nodes.get(key) === node) {
						panes.nodes.delete(key)
					}
				}),
		).pipe(Effect.as(Component.noop)),
)

const hotkeyOptions = (): AppHotkeyOptions => ({ scopes: [HOTKEY_SCOPES.DIFF_FULLSCREEN], preventDefault: true })

const press = (keys: string, request: FullscreenPaneRequest): Stream.Stream<FullscreenPaneRequest> =>
	appHotkeyStream(keys, hotkeyOptions()).pipe(Stream.map(() => request))

// Every key the hook bound while `enabled`: the pane keys always, the tree keys while the tree owns, the comment keys while the comments do.
export const fullscreenPaneHotkeyStream = (owner: FullscreenDiffPane): Stream.Stream<FullscreenPaneRequest> => {
	const streams = [press('shift+h', 'focusPreviousPane'), press('shift+l', 'focusNextPane')]
	if (owner === 'tree') {
		streams.push(
			press('j', 'focusNextTreeItem'),
			press('k', 'focusPreviousTreeItem'),
			press('n', 'focusNextTreeDirectory'),
			press('p', 'focusPreviousTreeDirectory'),
			press('h', 'collapseTreeItem'),
			press('l', 'expandTreeItem'),
			press('g>g', 'focusFirstTreeItem'),
			press('shift+g', 'focusLastTreeItem'),
			press('enter', 'openTreeFile'),
		)
	}
	if (owner === 'comments') {
		streams.push(
			press('j', 'focusNextComment'),
			press('k', 'focusPreviousComment'),
			press('n', 'focusNextThread'),
			press('p', 'focusPreviousThread'),
		)
	}
	return Stream.mergeAll(streams, { concurrency: 'unbounded' })
}

// shift+h / shift+l: the pane to focus, or null when the owner is already at that end.
export const fullscreenPaneMove = (
	owner: FullscreenDiffPane,
	request: FullscreenPaneRequest,
): FullscreenDiffPane | null => {
	if (request === 'focusPreviousPane') {
		if (owner === 'tree') {
			return null
		}
		return owner === 'comments' ? 'editor' : 'tree'
	}
	if (request === 'focusNextPane') {
		if (owner === 'comments') {
			return null
		}
		return owner === 'tree' ? 'editor' : 'comments'
	}
	return null
}

const TREE_ACTIONS = new Map<FullscreenPaneRequest, DiffFileTreeAction>([
	['focusNextTreeItem', 'focusNext'],
	['focusPreviousTreeItem', 'focusPrevious'],
	['focusNextTreeDirectory', 'focusNextSiblingDirectory'],
	['focusPreviousTreeDirectory', 'focusPreviousSiblingDirectory'],
	['collapseTreeItem', 'collapseFocused'],
	['expandTreeItem', 'expandFocused'],
	['focusFirstTreeItem', 'focusFirst'],
	['focusLastTreeItem', 'focusLast'],
	['openTreeFile', 'openFocusedFile'],
])

// The `DiffFileTree` command a request stands for, or null when it is not a tree key.
export const fullscreenTreeAction = (request: FullscreenPaneRequest): DiffFileTreeAction | null =>
	TREE_ACTIONS.get(request) ?? null

export type FullscreenCommentsStep = 'nextComment' | 'previousComment' | 'nextThread' | 'previousThread'

const COMMENT_STEPS = new Map<FullscreenPaneRequest, FullscreenCommentsStep>([
	['focusNextComment', 'nextComment'],
	['focusPreviousComment', 'previousComment'],
	['focusNextThread', 'nextThread'],
	['focusPreviousThread', 'previousThread'],
])

export const fullscreenCommentsStep = (request: FullscreenPaneRequest): FullscreenCommentsStep | null =>
	COMMENT_STEPS.get(request) ?? null

export const stepFullscreenComments = (panes: FullscreenPanes, step: FullscreenCommentsStep): Effect.Effect<void> =>
	Effect.sync(() => {
		const container = panes.nodes.get('commentsPane') ?? null
		switch (step) {
			case 'nextComment':
				focusRelative(container, 1)
				return
			case 'previousComment':
				focusRelative(container, -1)
				return
			case 'nextThread':
				focusThreadRelative(container, 1)
				return
			case 'previousThread':
				focusThreadRelative(container, -1)
				return
		}
	})

// What `focusPane(next)` asked of the rest of the screen besides focusing the pane node.
export const fullscreenPaneFocusPlan = (next: FullscreenDiffPane, commentsOpen: boolean) => ({
	openComments: next === 'comments' && !commentsOpen,
	focusTreeFirst: next === 'tree',
})

// The DOM half of `focusPane`: remember to focus the comments once they mount, focus the pane's node, step into the comments.
export const focusFullscreenPane = (
	panes: FullscreenPanes,
	next: FullscreenDiffPane,
	commentsOpen: boolean,
): Effect.Effect<void> =>
	Effect.sync(() => {
		if (next === 'comments' && !commentsOpen) {
			panes.pendingCommentsFocus = true
		}
		const key = PANE_KEYS.get(next)
		const pane = key === undefined ? undefined : panes.nodes.get(key)
		pane?.focus({ preventScroll: true })
		if (next === 'comments' && commentsOpen) {
			focusRelative(panes.nodes.get('commentsPane') ?? null, 1)
		}
	})
