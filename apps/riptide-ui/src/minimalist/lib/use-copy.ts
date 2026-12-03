import { toast } from 'sonner'

// `useCopy()`'s `copy(text, done, failure)`, for a Command body: `Effect.sync(() => copyText(text, 'Copied', 'Could not copy.'))`.
// The toast goes through Sonner, which `SonnerToastBridge` forwards to the minimalist toast, so the copy may outlive
// the menu that asked for it. The failure toast should tell people where to copy it by hand.
export const copyText = (text: string, done: string, failure: string): void =>
	void navigator.clipboard.writeText(text).then(
		() => toast(done),
		() => toast(failure),
	)
