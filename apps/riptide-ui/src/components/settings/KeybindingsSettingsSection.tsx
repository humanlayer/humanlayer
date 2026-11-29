import { Island } from '@humanlayer/ui/effect-ui/Island'

import { KeybindingsSettingsSection as KeybindingsSettingsSectionUi } from './KeybindingsSettingsSection.ui'

/**
 * Device-only keybinding choices. Values write straight to the persisted
 * settings store; there is no server call. Option labels show the
 * platform-primary modifier (`mod` renders as ⌘ on Apple platforms and Ctrl
 * elsewhere), matching the keycap conventions in `hotkeysCatalog.ts`.
 */
export function KeybindingsSettingsSection() {
	return <Island component={KeybindingsSettingsSectionUi} props={{}} />
}
