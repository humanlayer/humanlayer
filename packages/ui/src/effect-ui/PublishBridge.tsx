import { useLayoutEffect } from 'react'

import { useOptionalTheme } from '../components/theme-provider'
import { announceBridge, type BridgeKey, bridgeKey, stageBridge } from './bridge'

// Publishes one value into the bridge. Render it inside the provider that owns the value, before the children that mount Islands.
export function Publish<A>({ bridge, value }: { readonly bridge: BridgeKey<A>; readonly value: A }) {
  stageBridge(bridge, value)
  useLayoutEffect(announceBridge, [value])
  return null
}

export const ThemeBridge = bridgeKey<ReturnType<typeof useOptionalTheme>>('ui/theme')

// The packages/ui root contexts. Render it inside ThemeProvider (the app root and each Storybook preview do).
export function PublishUiBridge() {
  return <Publish bridge={ThemeBridge} value={useOptionalTheme()} />
}
