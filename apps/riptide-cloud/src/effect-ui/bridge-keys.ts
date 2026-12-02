import type { HotkeysScopeContextType } from '@humanlayer/react-hotkeys-hook'
import { bridgeKey } from '@humanlayer/ui/effect-ui/bridge'
import type { QueryClient } from '@tanstack/query-core'
import type { RegisteredRouter } from '@tanstack/react-router'
import type { useAuth } from '@workos-inc/authkit-react'

import type { RiptideApi } from '@/api/client'
import type { SyncContextValue, SyncInternalContextValue } from '@/providers/SyncProvider.shared'

// One key per root-level value the ports read. The provider that owns the value publishes it; add a key here and a
// publish there when a port needs another root-level value. Values a nearer ancestor provides (artifact viewer, sidebar...) are props.
// The theme is `ThemeBridge` from `@humanlayer/ui/effect-ui/theme-bridge`; the sidebar is the `SidebarParts` of `sidebar.ui.ts`.
export const AuthBridge = bridgeKey<ReturnType<typeof useAuth>>('cloud/auth')
export const ApiBridge = bridgeKey<RiptideApi>('cloud/api')
export const QueryClientBridge = bridgeKey<QueryClient>('cloud/queryClient')
export const RouterBridge = bridgeKey<RegisteredRouter>('cloud/router')
// null outside a signed-in app frame, where `useSync()` threw.
export const SyncBridge = bridgeKey<SyncContextValue | null>('cloud/sync')
export const SyncInternalBridge = bridgeKey<SyncInternalContextValue | null>('cloud/syncInternal')
export const HotkeyScopesBridge = bridgeKey<HotkeysScopeContextType>('cloud/hotkeyScopes')
