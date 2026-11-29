import { Story } from '@effect/ui/testing'
import { expect, it } from 'vitest'

import {
	KeybindingsSettingsSection,
	KeybindingsSettingsSectionMessage,
	WriteArchiveKeybinding,
} from './KeybindingsSettingsSection.ui'
import {
	EnsureTipPreferences,
	ResetLargeWorkspace,
	ResetTipsDisplay,
	TipsSettingsSection,
	TipsSettingsSectionMessage,
	WriteBooleanPreference,
} from './TipsSettingsSection.ui'

it('keybindings: a pick shows at once and is written to the settings store', () => {
	const s = Story.start(KeybindingsSettingsSection, {})
	s.send(KeybindingsSettingsSectionMessage.PickedArchiveKeybinding({ binding: 'e' })).expectExact(
		WriteArchiveKeybinding,
	)
	expect(s.model.archive).toBe('e')
	expect(s.pending[0]?.command.args).toEqual({ binding: 'e' })
})

it('tips: writes the defaults a missing key needs, then follows its switches and resets', () => {
	const s = Story.start(TipsSettingsSection, {})
	expect(s.pending[0]?.command.name).toBe(EnsureTipPreferences.name)
	s.resolve(EnsureTipPreferences, undefined)
	s.send(TipsSettingsSectionMessage.ToggledShowPhaseTips({ checked: false })).expectExact(WriteBooleanPreference)
	expect(s.model.tipsSilenced).toBe(true)
	expect(s.pending[0]?.command.args).toMatchObject({ value: true })
	s.resolve(WriteBooleanPreference, undefined)
	s.send(TipsSettingsSectionMessage.ClickedResetTipsDisplay()).expectExact(ResetTipsDisplay)
	expect(s.model.dismissedTipTypes).toEqual([])
	s.resolve(ResetTipsDisplay, undefined)
	s.send(TipsSettingsSectionMessage.ClickedResetLargeWorkspace()).expectExact(ResetLargeWorkspace)
	expect(s.model.largeWorkspaceAlwaysAllow).toBe(false)
})
