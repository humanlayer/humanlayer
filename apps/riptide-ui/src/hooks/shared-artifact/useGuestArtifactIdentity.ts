import { Effect } from 'effect'
import { uuidv7 } from 'uuidv7'

export interface GuestArtifactIdentity {
	anonymousAuthorId: string
	guestName: string
	guestEmail?: string
}

export function fingerprint(value: string): string {
	let hash = 5381
	for (const character of value) hash = (hash * 33) ^ character.charCodeAt(0)
	return (hash >>> 0).toString(36)
}

export function storageKey(artifactId: string, shareKey: string) {
	return `humanlayer:shared-artifact-commenter:${artifactId}:${fingerprint(shareKey)}`
}

export function readStoredIdentity(key: string): GuestArtifactIdentity | null {
	try {
		const raw = localStorage.getItem(key)
		return raw ? (JSON.parse(raw) as GuestArtifactIdentity) : null
	} catch {
		return null
	}
}

export type AccountUser = { id: string; email: string; firstName?: string | null; lastName?: string | null }

// `useGuestArtifactIdentity(artifactId, shareKey)` as plain pieces for an owner component. The owner's Model holds
//   guestIdentity: opaque<GuestArtifactIdentity | null>() (init: `initialGuestIdentity(artifactId, shareKey)`),
//   dialogOpen: Schema.Boolean (false), anonymousAuthorId: Schema.String (init: `initialAnonymousAuthorId(...)`),
//   prompt: opaque<GuestIdentityPrompt>() (init: `makeGuestIdentityPrompt()`).
// The signed-in user is `readBridge(AuthBridge).user` (read in `init`, and re-read through `bridgeStream(AuthBridge)`).
// The result of `guestIdentityOf(...)` is the hook's `identity`.

export const initialGuestIdentity = (artifactId: string, shareKey: string): GuestArtifactIdentity | null =>
	readStoredIdentity(storageKey(artifactId, shareKey))

export interface AccountIdentity {
	readonly key: string
	readonly identity: GuestArtifactIdentity
}

const guestNameOf = (user: AccountUser): string =>
	[user.firstName, user.lastName].filter(Boolean).join(' ') || user.email

const accountKeyOf = (artifactId: string, shareKey: string, user: AccountUser | null): string | null =>
	user
		? `${storageKey(artifactId, shareKey)}:account:${fingerprint(`${user.id}:${guestNameOf(user)}:${user.email}`)}`
		: null

// The anonymous author id, fixed once at the first render in React (`useState` initialiser): a stored one for the
// account's key wins, a fresh uuid otherwise.
export const initialAnonymousAuthorId = (artifactId: string, shareKey: string, user: AccountUser | null): string => {
	const key = accountKeyOf(artifactId, shareKey, user)
	return (key && readStoredIdentity(key)?.anonymousAuthorId) || uuidv7()
}

// `useAccountIdentity`: a signed-in viewer comments as a guest named after their account.
export const accountIdentityOf = (
	artifactId: string,
	shareKey: string,
	user: AccountUser | null,
	anonymousAuthorId: string,
): AccountIdentity | null => {
	const key = accountKeyOf(artifactId, shareKey, user)
	if (!key || !user?.email) {
		return null
	}
	return { key, identity: { anonymousAuthorId, guestName: guestNameOf(user), guestEmail: user.email } }
}

// The hook's `identity` and the storage `key` `rememberIdentity` writes to.
export const guestIdentityOf = (input: {
	readonly artifactId: string
	readonly shareKey: string
	readonly account: AccountIdentity | null
	readonly guestIdentity: GuestArtifactIdentity | null
}) => ({
	identity: input.account?.identity ?? input.guestIdentity,
	key: input.account?.key ?? storageKey(input.artifactId, input.shareKey),
})

// `rememberIdentity`: persist, then the owner sets `guestIdentity` to `next`.
export const rememberGuestIdentity = (key: string, next: GuestArtifactIdentity): Effect.Effect<void> =>
	Effect.sync(() => {
		localStorage.setItem(key, JSON.stringify(next))
	})

// The hook's `pendingRef` / `rejectPendingRef`: one outstanding request for an identity, settled by provide or cancel.
export interface GuestIdentityPrompt {
	readonly require: (
		identity: GuestArtifactIdentity | null,
		openDialog: () => void,
	) => Effect.Effect<GuestArtifactIdentity, DOMException>
	readonly provide: (input: { guestName: string; guestEmail?: string }) => GuestArtifactIdentity
	readonly cancel: () => void
}

export const makeGuestIdentityPrompt = (): GuestIdentityPrompt => {
	let resolvePending: ((identity: GuestArtifactIdentity) => void) | null = null
	let rejectPending: ((reason: DOMException) => void) | null = null
	const settle = () => {
		resolvePending = null
		rejectPending = null
	}
	return {
		// `requireIdentity`: the known identity at once; otherwise open the dialog and wait for provide or cancel.
		require: (identity, openDialog) => {
			if (identity) {
				return Effect.succeed(identity)
			}
			return Effect.suspend(() => {
				openDialog()
				return Effect.tryPromise({
					try: () =>
						new Promise<GuestArtifactIdentity>((resolve, reject) => {
							resolvePending = resolve
							rejectPending = reject
						}),
					// SAFETY: the only rejection is `cancel`'s DOMException.
					catch: (reason) => reason as DOMException,
				})
			})
		},
		// `provideIdentity`: the owner also closes the dialog.
		provide: (input) => {
			const next: GuestArtifactIdentity = {
				anonymousAuthorId: uuidv7(),
				guestName: input.guestName.trim(),
				guestEmail: input.guestEmail?.trim() || undefined,
			}
			resolvePending?.(next)
			settle()
			return next
		},
		// `cancelIdentity`: the owner also closes the dialog.
		cancel: () => {
			rejectPending?.(new DOMException('Guest identity collection cancelled', 'AbortError'))
			settle()
		},
	}
}
