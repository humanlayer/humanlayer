import { Story } from '@effect/ui/testing'
import { expect, it } from 'vitest'

import {
	CreateToken,
	PersonalAccessTokensSettingsSection,
	PersonalAccessTokensSettingsSectionMessage as message,
	RefreshTokens,
	RevokeToken,
} from './PersonalAccessTokensSettingsSection.ui'

it('personal access tokens: creates with the trimmed name and the picked expiry, then shows the secret once', () => {
	const s = Story.start(PersonalAccessTokensSettingsSection, {})
	s.send(message.SubmittedCreateForm())
	expect(s.pending).toEqual([])
	s.send(message.UpdatedName({ value: '  CI  ' }))
	s.send(message.PickedExpiry({ value: '90' }))
	s.send(message.SubmittedCreateForm()).expectExact(CreateToken)
	expect(s.model.isCreating).toBe(true)
	expect(s.pending[0]?.command.args).toEqual({ name: 'CI', expiresInDays: 90 })
	s.resolve(CreateToken, message.SucceededCreateToken({ value: 'secret' })).expectExact(RefreshTokens)
	expect(s.model.createdValue).toBe('secret')
	expect(s.model.form.values.name).toBe('')
	expect(s.model.expiresInDays).toBe(30)
})

it('personal access tokens: revoke asks first, then revokes the chosen token', () => {
	const s = Story.start(PersonalAccessTokensSettingsSection, {})
	s.send(message.ClickedRevoke({ id: 't1', name: 'CI' }))
	expect(s.model.revokeTarget).toEqual({ id: 't1', name: 'CI' })
	s.send(message.ConfirmedRevoke()).expectExact(RevokeToken)
	expect(s.pending[0]?.command.args).toEqual({ id: 't1' })
	s.resolve(RevokeToken, message.SucceededRevokeToken()).expectExact(RefreshTokens)
	expect(s.model.revokeTarget).toBeNull()
})
