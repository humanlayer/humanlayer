import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { Stream } from 'effect'

import { type LocalHostIdState, readProcessHostId, subscribeToProcessHostId } from './use-colocated'

// `useLocalHostIdState()` as a Stream: the process-wide store the hook reads (one copy, in `use-colocated.ts`), now
// and after each change. Subscribing is what asks the desktop shell for the host id, as it did for the hook.
//   Subscription.make('localHost', localHostIdStateStream().pipe(Stream.map(toMessage)))
export const localHostIdStateStream = (): Stream.Stream<LocalHostIdState> =>
	storeStream({ subscribe: subscribeToProcessHostId, read: readProcessHostId })

// `useLocalHostId()`.
export const localHostIdStream = (): Stream.Stream<string | null> =>
	localHostIdStateStream().pipe(
		Stream.map((state) => state.localHostId),
		Stream.changes,
	)

// The state now, for `init`.
export const readLocalHostIdState = (): LocalHostIdState => readProcessHostId()

// What `useIsColocated(hostId)` computed from the local host id.
export const isColocatedHost = (localHostId: string | null, hostId: string | null | undefined): boolean =>
	Boolean(localHostId && hostId && localHostId === hostId)
