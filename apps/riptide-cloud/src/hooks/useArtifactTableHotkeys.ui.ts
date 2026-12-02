import { Data, Stream } from 'effect'

import { hotkeyStream } from '@/effect-ui/hotkeys.ui'

import type { HotkeyScope } from './hotkeys/scopes'

// What an artifact-table hotkey asked for. `Activate` carries the focused artifact id: look it up in the table's artifacts and do
// nothing when it is not there, as the hook's `focusedArtifact` (null when not found) did.
export type ArtifactTableHotkeyAction = Data.TaggedEnum<{
	FocusNext: {}
	FocusPrevious: {}
	Activate: { readonly artifactId: string }
}>

export const ArtifactTableHotkeyAction = Data.taggedEnum<ArtifactTableHotkeyAction>()

// The hook's `focusedArtifact` / `hasFocus` return values, for the view and the Command that handles `Activate`.
export const focusedArtifactOf = <T extends { readonly id: string }>(
	artifacts: readonly T[],
	focusedArtifactId: string | null,
): T | null => artifacts.find((artifact) => artifact.id === focusedArtifactId) ?? null

// `useArtifactTableHotkeys({ artifacts, focusedArtifactId, scope, enabled, onFocusNext, onFocusPrevious, onActivateArtifact })` as one
// Stream of actions, keyed on the primitives:
//   Subscription.make('artifact-table-hotkeys', [scope, enabled, focusedArtifactId],
//     ([scope, enabled, focusedArtifactId]) =>
//       artifactTableHotkeyStream({ scope, enabled, focusedArtifactId }).pipe(Stream.map(toMessage)))
// `enabled` defaults to true as in the hook; `hasFocus` is `focusedArtifactId !== null`.
export const artifactTableHotkeyStream = (input: {
	readonly scope: HotkeyScope
	readonly enabled?: boolean | undefined
	readonly focusedArtifactId: string | null
}): Stream.Stream<ArtifactTableHotkeyAction> => {
	const { scope, enabled = true, focusedArtifactId } = input
	if (!enabled) {
		return Stream.empty
	}
	const options = { scopes: [scope] }
	const streams: Stream.Stream<ArtifactTableHotkeyAction>[] = [
		hotkeyStream('j', options).pipe(Stream.map(() => ArtifactTableHotkeyAction.FocusNext())),
		hotkeyStream('k', options).pipe(Stream.map(() => ArtifactTableHotkeyAction.FocusPrevious())),
	]
	if (focusedArtifactId !== null) {
		streams.push(
			hotkeyStream('enter', options).pipe(
				Stream.map(() => ArtifactTableHotkeyAction.Activate({ artifactId: focusedArtifactId })),
			),
		)
	}
	return Stream.mergeAll(streams, { concurrency: 'unbounded' })
}
