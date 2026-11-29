import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect } from 'effect'
import { expect, it, vi } from 'vitest'

import { AuthBridge, RouterBridge } from '@/effect-ui/bridge-keys'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

import { readSettingsVisibilityContext, redirectIfSettingsSectionHidden } from './settings-sections.ui'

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
