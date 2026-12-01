import type { useOptionalTheme } from '../components/theme-provider'
import { bridgeKey } from './bridge'

// What the theme provider publishes for ported components: the theme value, or null outside a provider.
export const ThemeBridge = bridgeKey<ReturnType<typeof useOptionalTheme>>('ui/theme')
