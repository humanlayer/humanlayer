import { Stream } from 'effect'

import { storeStream } from '../effect-ui/store'

// `useSessionStorage` (@uidotdev/usehooks) stores JSON under the key and tells every reader with a window `storage` event; so does this, which keeps both worlds in step.
const dispatchStorageEvent = (key: string, newValue: string | null) => {
  window.dispatchEvent(new StorageEvent('storage', { key, newValue }))
}

export const readDraft = (key: string): string => {
  const raw = window.sessionStorage.getItem(key)
  const parsed: unknown = raw ? JSON.parse(raw) : ''
  return typeof parsed === 'string' ? parsed : ''
}

// The draft under `key` ('' when there is none), now and after each change. Declare it in a Subscription keyed on the key: `Subscription.make('draft', [key], (key) => draftFieldStream(key).pipe(Stream.map(toMessage)))`.
export const draftFieldStream = (key: string): Stream.Stream<string> =>
  storeStream({
    subscribe: (changed) => {
      window.addEventListener('storage', changed)
      return () => window.removeEventListener('storage', changed)
    },
    read: () => readDraft(key),
  })

// Remove the draft key. Call inside a Command's `Effect.sync`.
export const clearDraftField = (key: string) => {
  window.sessionStorage.removeItem(key)
  dispatchStorageEvent(key, null)
}

// Persist the draft; an empty or whitespace-only value removes the key. Call inside a Command's `Effect.sync`.
export const writeDraftField = (key: string, value: string) => {
  if (value.trim() === '') {
    clearDraftField(key)
    return
  }
  const stringified = JSON.stringify(value)
  window.sessionStorage.setItem(key, stringified)
  dispatchStorageEvent(key, stringified)
}
