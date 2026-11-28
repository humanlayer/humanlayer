import { HotkeysProvider } from '@humanlayer/react-hotkeys-hook'
import type { PropsWithChildren } from 'react'

import { PublishAppBridge } from '@/effect-ui/PublishAppBridge'

export function SharedArtifactProviders({ children }: PropsWithChildren) {
	return (
		<HotkeysProvider initiallyActiveScopes={['*', '.']}>
			<PublishAppBridge />
			{children}
		</HotkeysProvider>
	)
}
