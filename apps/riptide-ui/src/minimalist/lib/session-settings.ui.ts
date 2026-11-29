import type { Session } from '@humanlayer/db/tables/sessions'
import { Effect } from 'effect'
import { toast } from 'sonner'

import { readApi } from '@/effect-ui/query.ui'
import { handoffBlockedReason } from '@/lib/harness-handoff'
import type { ComposerSettings } from '@/minimalist/lib/models'

// `useSessionSettings(session)` as pure steps and a Command body. The hook read the session's host (`hostViewOf` in
// `./data.ui`, the host row is its `host.host`) and the access (`canManageSession` from `./access.ui`); with those:
//   catalog:        modelCatalog(hostRow)   (`./models`)
//   handoffBlocked: sessionHandoffBlocked(session, canManageSession, hostOffline)   (`hostOffline` is `host !== null && !host.online`)
//   change:         changeSessionSettings(session.id, next, 'Model set to ...')
export const sessionHandoffBlocked = (
	session: Session | null,
	canManageSession: boolean,
	hostOffline: boolean,
): string | null => (session ? handoffBlockedReason(session, canManageSession, hostOffline) : null)

// `change(next, done)`: saves the new settings; `done` names the change in a toast, and a failure always shows one.
// The toasts go through Sonner, which `SonnerToastBridge` forwards to the minimalist toast.
export const changeSessionSettings = (sessionId: string, next: ComposerSettings, done?: string): Effect.Effect<void> =>
	Effect.tryPromise(() =>
		readApi().client.sessions.update({
			sessionId,
			model: next.model,
			effort: next.effort,
			fastMode: next.fastMode,
			permissionsMode: next.permissionsMode,
		}),
	).pipe(
		Effect.matchEffect({
			onSuccess: () =>
				Effect.sync(() => {
					if (done) {
						toast(done)
					}
				}),
			onFailure: () => Effect.sync(() => void toast('Could not change the session settings. Try again.')),
		}),
	)
