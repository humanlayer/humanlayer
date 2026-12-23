import { useCallback, useState } from 'react'

function readEntries(storageKey: string): string[] {
	try {
		const parsed: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
		return Array.isArray(parsed) ? parsed.filter((entry) => typeof entry === 'string') : []
	} catch {
		return []
	}
}

/**
 * Whether `entry` is in the list kept under `storageKey`, and a way to add or remove it. The list
 * lasts across reloads on this device, such as the projects you collapsed.
 */
export function useRemembered(storageKey: string, entry: string): [boolean, (remember: boolean) => void] {
	const [remembered, setRemembered] = useState(() => readEntries(storageKey).includes(entry))
	const remember = useCallback(
		(next: boolean) => {
			const others = readEntries(storageKey).filter((other) => other !== entry)
			try {
				localStorage.setItem(storageKey, JSON.stringify(next ? [...others, entry] : others))
			} catch {
				// Storage is blocked; the change still applies until reload.
			}
			setRemembered(next)
		},
		[storageKey, entry],
	)
	return [remembered, remember]
}
