import type { ArtifactDeliveryMode } from '@humanlayer/ui/artifact-viewer-v2'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Stream } from 'effect'

export const ARTIFACT_DELIVERY_MODE_KEY = 'riptide-artifact-v2-delivery-mode'

const DEFAULT_MODE: ArtifactDeliveryMode = 'send-and-resolve'

const readStored = (): string | null => {
	try {
		return window.localStorage.getItem(ARTIFACT_DELIVERY_MODE_KEY)
	} catch {
		return null
	}
}

const modeOf = (stored: string | null): ArtifactDeliveryMode => {
	if (stored === null) {
		return DEFAULT_MODE
	}
	try {
		return JSON.parse(stored) === 'send' ? 'send' : DEFAULT_MODE
	} catch {
		return DEFAULT_MODE
	}
}

// `useLocalStorage` announces its own writes as a synthetic `storage` event: the React hook hears them too.
const announce = (newValue: string | null) =>
	window.dispatchEvent(new StorageEvent('storage', { key: ARTIFACT_DELIVERY_MODE_KEY, newValue }))

// The hook's setter: call it inside a Command (`Effect.sync`).
export const setDeliveryMode = (mode: ArtifactDeliveryMode): void => {
	try {
		const stringified = JSON.stringify(mode)
		window.localStorage.setItem(ARTIFACT_DELIVERY_MODE_KEY, stringified)
		announce(stringified)
	} catch (error) {
		console.warn(error)
	}
}

// The port of `useDeliveryPreference`'s value: the mode now, then after each change. Like the hook, it stores the default
// when nothing is stored yet. Use it in a Subscription: `Subscription.make('delivery-mode', deliveryModeStream().pipe(Stream.map(toMessage)))`.
export const deliveryModeStream = (): Stream.Stream<ArtifactDeliveryMode> =>
	Stream.unwrap(
		Effect.sync(() => {
			if (readStored() === null) {
				setDeliveryMode(DEFAULT_MODE)
			}
			return storeStream({
				subscribe: (changed) => {
					window.addEventListener('storage', changed)
					return () => window.removeEventListener('storage', changed)
				},
				read: () => modeOf(readStored()),
			})
		}),
	)
