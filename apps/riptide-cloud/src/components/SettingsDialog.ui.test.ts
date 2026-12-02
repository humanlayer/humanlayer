import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { afterEach, expect, it } from 'vitest'

import { useSettingsStore } from '@/hooks/stores/settingsStore'

import { SettingsDialog } from './SettingsDialog.ui'

const render = () => Effect.runPromise(HtmlServer.renderToHtml(SettingsDialog, {}).pipe(Effect.map(({ html }) => html)))

afterEach(() => {
	useSettingsStore.setState({ isOpen: false, syncForceMode: 'auto' })
})

it('draws nothing while the settings store is closed', async () => {
	expect(await render()).not.toContain('Sync Mode Override')
})

it('draws the sync settings once the store opens, with the stored force mode selected', async () => {
	useSettingsStore.setState({ isOpen: true, syncForceMode: 'electric' })
	const html = await render()
	expect(html).toContain('Settings')
	expect(html).toContain('Sync Mode Override')
	expect(html).toContain('Collection Status')
	expect(html).toContain('Force Electric')
})
