import { Island } from '@humanlayer/ui/effect-ui/Island'

import {
	LauncherV3ComposerShellDemo as LauncherV3ComposerShellDemoUi,
	LauncherV3WidthMatrixShellDemo as LauncherV3WidthMatrixShellDemoUi,
} from './launcher-v3-width-matrix-shell-demo.ui'

export function LauncherV3ComposerShellDemo() {
	return <Island component={LauncherV3ComposerShellDemoUi} props={{ idPrefix: 'launcher-composer' }} />
}

export function LauncherV3WidthMatrixShellDemo() {
	return <Island component={LauncherV3WidthMatrixShellDemoUi} props={{}} />
}
