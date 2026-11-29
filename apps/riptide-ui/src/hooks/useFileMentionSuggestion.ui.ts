import { Effect } from 'effect'

import {
	computePosition,
	continueFileMentionQuery,
	type FileMentionSuggestionProps,
	insertFileMention,
} from './useFileMentionSuggestion'

// `useFileMentionSuggestion(enabled)` as plain functions. The hook's state (`fileMentionOpen`, `fileMentionPosition`,
// `fileMentionQuery`) is the owner's Model; the ref to the latest tiptap suggestion props is a Model field holding
// `opaque<FileMentionSuggestionProps | null>()`; the dropdown ref's `onKeyDown` is a function the owner passes in.
//
// `fileMentionSuggestion(enabled, handlers)` builds the object the hook memoised on `enabled`; build it where the
// editor is created. The handlers run from tiptap, outside the Effect runtime: they send the owner's messages:
//   started / updated -> store `props` and `props.query ?? ''`, and the position from `fileMentionPositionOf(props)`
//   (when it returns one), and for `started` set open
//   exited -> clear the props and the query, close
//   escaped -> close
//   dropdownKeyDown -> the dropdown's key handler, `false` when it has none
export interface FileMentionSuggestionHandlers {
	readonly started: (props: FileMentionSuggestionProps) => void
	readonly updated: (props: FileMentionSuggestionProps) => void
	readonly exited: () => void
	readonly escaped: () => void
	readonly dropdownKeyDown: (event: KeyboardEvent) => boolean
}

export const fileMentionSuggestion = (enabled: boolean, handlers: FileMentionSuggestionHandlers) => {
	if (!enabled) {
		return undefined
	}
	return {
		render: () => ({
			onStart: (props: FileMentionSuggestionProps) => handlers.started(props),
			onUpdate: (props: FileMentionSuggestionProps) => handlers.updated(props),
			onExit: () => handlers.exited(),
			onKeyDown: ({ event }: { event: KeyboardEvent }) => {
				if (event.key === 'Escape') {
					handlers.escaped()
					return true
				}
				return handlers.dropdownKeyDown(event)
			},
		}),
		command: insertFileMention,
	}
}

// What the hook did with `props.clientRect?.()`: the dropdown's position, or `null` to leave it where it was.
export const fileMentionPositionOf = (props: FileMentionSuggestionProps): ReturnType<typeof computePosition> | null => {
	const rect = props.clientRect?.()
	return rect ? computePosition(rect) : null
}

// The position the hook's state started from.
export const initialFileMentionPosition = {
	top: 0,
	left: 0,
	right: 0,
	maxWidth: 0,
	direction: 'down' as 'up' | 'down',
	horizontal: 'left' as 'left' | 'right',
}

// `commandAndClose(item)`: a Command body that completes the mention; the owner sets `open` to false.
export const commandAndClose = (
	props: FileMentionSuggestionProps | null,
	item: { id: string; label: string; isDirectory: boolean; isArtifact: boolean },
): Effect.Effect<void> =>
	Effect.sync(() => {
		props?.command(item)
	})

// `continueQuery(text)`: a Command body that rewrites the mention being typed and leaves the dropdown open.
export const continueQuery = (props: FileMentionSuggestionProps | null, text: string): Effect.Effect<void> =>
	Effect.sync(() => {
		if (props) {
			continueFileMentionQuery(props, text)
		}
	})
