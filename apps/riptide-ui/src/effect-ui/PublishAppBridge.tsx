import { useHotkeysScopeContext } from '@humanlayer/react-hotkeys-hook'
import { Publish, PublishUiBridge } from '@humanlayer/ui/effect-ui/PublishBridge'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { useAuth } from '@workos-inc/authkit-react'
import { useContext } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { useRiptideApi } from '@/orpc/client'

import {
	ApiBridge,
	AuthBridge,
	HotkeyScopesBridge,
	QueryClientBridge,
	RouterBridge,
	SyncBridge,
	SyncInternalBridge,
} from './bridge-keys'

// Everything the React root provides, for the @effect/ui trees inside it. Render it first inside the innermost root
// provider. It goes when the root itself is ported: the root port then publishes these values.
export function PublishAppBridge() {
	return (
		<>
			<PublishUiBridge />
			<Publish bridge={AuthBridge} value={useAuth()} />
			<Publish bridge={ApiBridge} value={useRiptideApi()} />
			<Publish bridge={QueryClientBridge} value={useQueryClient()} />
			<Publish bridge={RouterBridge} value={useRouter()} />
			<Publish bridge={SyncBridge} value={useContext(SyncContext)} />
			<Publish bridge={SyncInternalBridge} value={useContext(SyncInternalContext)} />
			<Publish bridge={HotkeyScopesBridge} value={useHotkeysScopeContext()} />
		</>
	)
}
