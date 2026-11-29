import { Island } from '@humanlayer/ui/effect-ui/Island'

import { DevWarmupNotice as DevWarmupNoticeUi, type WarmupHotContext } from './DevWarmupNotice.ui'

// DEV is Vite's serving mode, not the release channel (packaged dev builds are production).
export function DevWarmupNotice({ hot = import.meta.hot }: { hot?: WarmupHotContext | null }) {
	if (!import.meta.env.DEV || !hot) return null
	return <Island component={DevWarmupNoticeUi} props={{ hot }} />
}
