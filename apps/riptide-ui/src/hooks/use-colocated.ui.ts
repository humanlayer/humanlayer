import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { Stream } from 'effect'

import { getHostId } from '@/integrations/desktop/host'
import { isDesktop } from '@/lib/utils'

export interface LocalHostIdState {
	localHostId: string | null
	isResolved: boolean
}

const BROWSER_STATE: LocalHostIdState = { localHostId: null, isResolved: true }
const UNRESOLVED_STATE: LocalHostIdState = { localHostId: null, isResolved: false }
const FAILED_STATE: LocalHostIdState = { localHostId: null, isResolved: true }

const HOST_ID_TIMEOUT_MS = 2_500

let processHostIdState: LocalHostIdState = UNRESOLVED_STATE
let processHostIdRequest: Promise<void> | null = null
let processHostIdTimeout: ReturnType<typeof setTimeout> | undefined
const processHostIdListeners = new Set<() => void>()

function settleProcessHostId(state: LocalHostIdState) {
	processHostIdState = state
	for (const listener of processHostIdListeners) listener()
}

function requestProcessHostId() {
	if (processHostIdRequest) return
	const request: Promise<void> = getHostId().then(
		(localHostId) => {
			if (processHostIdRequest !== request) return
			clearTimeout(processHostIdTimeout)
			settleProcessHostId({ localHostId, isResolved: true })
		},
		() => {
			if (processHostIdRequest !== request) return
			clearTimeout(processHostIdTimeout)
			processHostIdRequest = null
			settleProcessHostId(FAILED_STATE)
		},
	)
	processHostIdRequest = request
	processHostIdTimeout = setTimeout(() => {
		if (processHostIdState === UNRESOLVED_STATE) settleProcessHostId(FAILED_STATE)
	}, HOST_ID_TIMEOUT_MS)
}

export function resetLocalHostIdForTesting() {
	clearTimeout(processHostIdTimeout)
	processHostIdRequest = null
	processHostIdState = UNRESOLVED_STATE
}

export function subscribeToProcessHostId(listener: () => void) {
	processHostIdListeners.add(listener)
	if (isDesktop() && (processHostIdState === UNRESOLVED_STATE || processHostIdState === FAILED_STATE)) {
		requestProcessHostId()
	}
	return () => {
		processHostIdListeners.delete(listener)
	}
}

export function readProcessHostId(): LocalHostIdState {
	return isDesktop() ? processHostIdState : BROWSER_STATE
}

// `useLocalHostIdState()` as a Stream: the process-wide store the hook reads (one copy, above), now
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
