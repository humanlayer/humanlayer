import { Island } from '@humanlayer/ui/effect-ui/Island'

import { LocalDaemonSetting as LocalDaemonSettingUi } from './LocalDaemonSetting.ui'

/** Desktop-only control for the daemon this app runs on this device. */
export function LocalDaemonSetting() {
	return <Island component={LocalDaemonSettingUi} props={{}} />
}
