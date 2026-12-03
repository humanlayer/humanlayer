import { stageBridge } from '@humanlayer/ui/runtime/bridge'
import { Effect } from 'effect'
import { describe, expect, it, test, vi } from 'vitest'

import { AuthBridge, RouterBridge } from '@/app/bridge-keys'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

import {
	isSettingsSectionVisible,
	readSettingsVisibilityContext,
	redirectIfSettingsSectionHidden,
	SETTINGS_SECTION_GROUPS,
	SETTINGS_SECTION_LABELS,
	SETTINGS_SECTION_PATHS,
	shouldSuppressSettingsSectionTitle,
} from './settings-sections'

describe('administration settings registration', () => {
	test('registers access requests and users in Administration', () => {
		expect(SETTINGS_SECTION_PATHS['access-requests']).toBe('/settings/access-requests')
		expect(SETTINGS_SECTION_LABELS['access-requests']).toBe('Access requests')
		expect(SETTINGS_SECTION_PATHS.users).toBe('/settings/users')
		expect(SETTINGS_SECTION_LABELS.users).toBe('Users')
		expect(SETTINGS_SECTION_GROUPS).toContainEqual({
			label: 'Administration',
			sections: ['access-requests', 'users'],
		})
		expect(shouldSuppressSettingsSectionTitle('access-requests')).toBe(true)
		expect(shouldSuppressSettingsSectionTitle('general')).toBe(false)
	})

	test('is visible only to organization admins', () => {
		const base = { billingPreviewEnabled: false, projectsV2Enabled: false }
		expect(isSettingsSectionVisible('access-requests', { ...base, roles: ['admin'] })).toBe(true)
		expect(isSettingsSectionVisible('access-requests', { ...base, roles: ['member'] })).toBe(false)
		expect(isSettingsSectionVisible('access-requests', { ...base, roles: undefined })).toBe(false)
		expect(isSettingsSectionVisible('users', { ...base, roles: ['admin'] })).toBe(true)
		expect(isSettingsSectionVisible('users', { ...base, roles: ['member'] })).toBe(false)
	})
})

const stage = (roles: string[]) => {
	const navigate = vi.fn(() => Promise.resolve())
	// SAFETY: the redirect only calls `navigate` on the router.
	stageBridge(RouterBridge, { navigate } as never)
	stageBridge(AuthBridge, { roles } as never)
	return navigate
}

it('settings sections: reads the roles and the two settings toggles', () => {
	stage(['admin'])
	useSettingsStore.setState({ billingPreviewEnabled: true, projectsV2Enabled: false })
	expect(readSettingsVisibilityContext()).toEqual({
		roles: ['admin'],
		billingPreviewEnabled: true,
		projectsV2Enabled: false,
	})
})

it('settings sections: bounces a hidden section to General, replacing the entry, and leaves a visible one', async () => {
	const navigate = stage(['member'])
	useSettingsStore.setState({ projectsV2Enabled: false })
	await Effect.runPromise(redirectIfSettingsSectionHidden('users'))
	expect(navigate).toHaveBeenCalledWith({ to: '/settings/general', replace: true })
	navigate.mockClear()
	await Effect.runPromise(redirectIfSettingsSectionHidden('general'))
	expect(navigate).not.toHaveBeenCalled()
})
