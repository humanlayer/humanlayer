import { Island } from '@humanlayer/ui/effect-ui/Island'

import { SettingsSyncHandler as SettingsSyncHandlerUi } from './SettingsSyncHandler.ui'

/**
 * Polls user settings every 10s and writes effective/org/user settings
 * into the Zustand settings store so they are available app-wide.
 */
export function SettingsSyncHandler() {
	return <Island component={SettingsSyncHandlerUi} props={{}} />
}
