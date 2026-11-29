import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Stream } from 'effect'

import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { type KeybindingDisplays, resolveKeybindingDisplays } from '@/hotkeysCatalog'

// `useKeybindingDisplays()` as a Stream of the settings-aware keycap displays, now and after each change to either
// keybinding. `readKeybindingDisplays()` is the same value for `init`.
//   Subscription.make('keybinding-displays', keybindingDisplaysStream().pipe(Stream.map(ChangedDisplays)))
export const readKeybindingDisplays = (): KeybindingDisplays => {
	const { archiveKeybinding, sendMessageKeybinding } = useSettingsStore.getState()
	return resolveKeybindingDisplays({ archiveKeybinding, sendMessageKeybinding })
}

export const keybindingDisplaysStream = (): Stream.Stream<KeybindingDisplays> =>
	Stream.zipLatest(
		zustandStream(useSettingsStore, (state) => state.archiveKeybinding),
		zustandStream(useSettingsStore, (state) => state.sendMessageKeybinding),
	).pipe(
		Stream.map(([archiveKeybinding, sendMessageKeybinding]) =>
			resolveKeybindingDisplays({ archiveKeybinding, sendMessageKeybinding }),
		),
	)
