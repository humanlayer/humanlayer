import { computeSessionPermissions, type SessionLike, type TaskAclPermission } from './useSessionPermissions'

// `useSessionPermissions(session, userId, effectiveTaskPermission, multiplayerPromptingEnabled)` as a pure step for
// `view`. The hook's clock is a Subscription (see `multiplayerPromptingNowStream`), its `useMemo` is this call:
//   Subscription.make('prompting-now', [expiresAt?.toString() ?? null], ([key]) =>
//     multiplayerPromptingNowStream(key === null ? null : BigInt(key)).pipe(Stream.map((now) => Message.Ticked({ now }))))
//   sessionPermissionsOf(session, userId, permission, enabled, model.now)
// with `expiresAt` the session's `multiplayer_prompting_expires_at`, and `now` starting at `Date.now()` in `init`.
export const sessionPermissionsOf = (
	session: SessionLike | undefined,
	userId: string | undefined,
	effectiveTaskPermission: TaskAclPermission,
	multiplayerPromptingEnabled: boolean,
	nowMillis: number,
) => computeSessionPermissions(session, userId, effectiveTaskPermission, multiplayerPromptingEnabled, nowMillis)
