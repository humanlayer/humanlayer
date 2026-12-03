import type { Theme } from '../components/theme-provider.ui'
import { bridgeKey } from './bridge'

// What the theme provider publishes for ported components: the theme value, or null outside a provider.
export const ThemeBridge = bridgeKey<{ theme: Theme; setTheme: (theme: Theme) => void } | undefined>('ui/theme')
