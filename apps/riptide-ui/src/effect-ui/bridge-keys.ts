import type { HotkeysScopeContextType } from '@humanlayer/react-hotkeys-hook'
import { bridgeKey } from '@humanlayer/ui/effect-ui/bridge'
import type { QueryClient } from '@tanstack/query-core'
import type { RegisteredRouter } from '@tanstack/react-router'
import type { useAuth } from '@workos-inc/authkit-react'

import type { SyncContextValue, SyncInternalContextValue } from '@/components/providers/SyncProvider'
import type { useRiptideApi } from '@/orpc/client'

// One key per root-level value the ports read. The provider that owns the value publishes it; add a key here and a
// publish there when a port needs another root-level value. Values a nearer ancestor provides (session detail, task diff...) are props.
export const AuthBridge = bridgeKey<ReturnType<typeof useAuth>>('app/auth')
export const ApiBridge = bridgeKey<ReturnType<typeof useRiptideApi>>('app/api')
export const QueryClientBridge = bridgeKey<QueryClient>('app/queryClient')
export const RouterBridge = bridgeKey<RegisteredRouter>('app/router')
export const SyncBridge = bridgeKey<SyncContextValue | null>('app/sync')
export const SyncInternalBridge = bridgeKey<SyncInternalContextValue | null>('app/syncInternal')
export const HotkeyScopesBridge = bridgeKey<HotkeysScopeContextType>('app/hotkeyScopes')
