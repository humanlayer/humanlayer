import type { Session } from '@humanlayer/db/tables/sessions'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Clock, Duration, Effect, Stream } from 'effect'

import { useSettingsStore } from '@/hooks/stores/settingsStore'
import {
	formatMultiplayerPromptingCountdown,
	isMultiplayerPromptingActive,
} from '@/hooks/useMultiplayerPromptingNow.ui'
import type { OrgMember } from '@/hooks/useOrgMembers.ui'
import { sessionPermissionsOf } from '@/hooks/useSessionPermissions.ui'
import { signedInTaskPermissionsStream, type TaskPermissions } from '@/hooks/useTaskPermissions.ui'

/**
 * A session is multiplayer once its owner has shared prompting, even after sharing ends, or once
 * more than one person has written in it. Its messages then show who sent them.
 */
export function isMultiplayerThread(
	session: Pick<Session, 'multiplayer_prompting_started_at'>,
	authorIds: readonly (string | null | undefined)[],
): boolean {
	if (session.multiplayer_prompting_started_at !== null) return true
	return new Set(authorIds.filter(Boolean)).size > 1
}

/** "Ada Lovelace", else the email, else "Someone" for a member this org doesn't list. */
export function memberName(member: Pick<OrgMember, 'firstName' | 'lastName' | 'email'> | undefined): string {
	if (!member) return 'Someone'
	return [member.firstName, member.lastName].filter(Boolean).join(' ') || member.email || 'Someone'
}

/** "Ada", else the part of the email before the @: for tight spots like the thread header. */
export function memberFirstName(member: Pick<OrgMember, 'firstName' | 'email'> | undefined): string {
	return member?.firstName || member?.email.split('@')[0] || 'Someone'
}

// `useSessionAccess(session)` as streams and pure steps. The Model holds what each stream reads, `view` and `update`
// derive the access with `sessionAccessOf`:
//
//   org ACLs        Subscription.make('taskOrgAcls', [taskId], ([taskId]) =>
//                     taskOrgAclsStream(orgAclsCollection, taskId).pipe(Stream.map(ChangedOrgAcls)))   (useTaskPermissions.ui)
//   user ACLs       Subscription.make('taskUserAcls', [taskId, userId], ...)                           (useTaskPermissions.ui)
//   settings        Subscription.make('prompting-enabled', multiplayerPromptingEnabledStream().pipe(Stream.map(ChangedEnabled)))
//   clock           Subscription.make('access-clock', [startedAt, expiresAt], ([startedAt, expiresAt]) =>
//                     sharingClockStream({ startedAt, expiresAt, tick: false }).pipe(Stream.map(Ticked)))
//                   declared only while `isGrantedPrompter(session, userId)`, with the keys from `sharingWindowKeys(session)`;
//                   `now` starts at `Date.now()` in `init`, and stays there while the Subscription is not declared.
//   access          sessionAccessOf(session, userId, taskPermissions, enabled, now)
// where `taskPermissions` is `taskPermissionsOf(sessionTaskOf(session), userId, orgAcls, userAcls)`.

export const multiplayerPromptingEnabledStream = (): Stream.Stream<boolean> =>
	zustandStream(useSettingsStore, (state) => state.orgSettings.multiplayerPromptingEnabled)

// The task a session's permissions are read on: the hook's `useMemo`.
export const sessionTaskOf = (
	session: Pick<Session, 'task_id' | 'resource_owner_user_id'> | undefined,
): { id: string; resource_owner_user_id: string } | undefined =>
	session?.task_id ? { id: session.task_id, resource_owner_user_id: session.resource_owner_user_id } : undefined

// Only a teammate on the list loses access with time, so only they wait on the clock.
export const isGrantedPrompter = (
	session: Pick<Session, 'created_by' | 'multiplayer_prompting_user_ids'> | undefined,
	userId: string | undefined,
): boolean => !!userId && session?.created_by !== userId && !!session?.multiplayer_prompting_user_ids?.includes(userId)

export const sessionAccessOf = (
	session: Session | undefined,
	userId: string | undefined,
	taskPermissions: Pick<TaskPermissions, 'effectivePermission'>,
	multiplayerPromptingEnabled: boolean,
	now: number,
) => sessionPermissionsOf(session, userId, taskPermissions.effectivePermission, multiplayerPromptingEnabled, now)

type SharingWindow = { startedAt: bigint | null; expiresAt: bigint | null }

// The Subscription keys of a sharing window: its two instants as strings, `null` for none.
export const sharingWindowKeys = (
	session: Pick<Session, 'multiplayer_prompting_started_at' | 'multiplayer_prompting_expires_at'>,
): { startedAt: string | null; expiresAt: string | null } => ({
	startedAt: session.multiplayer_prompting_started_at?.toString() ?? null,
	expiresAt: session.multiplayer_prompting_expires_at?.toString() ?? null,
})

const bigintOrNull = (key: string | null): bigint | null => (key === null ? null : BigInt(key))

/**
 * How long until the clock refreshes, from the time it last read: when the sharing window opens, when it closes, and
 * every second while `tick` drives a countdown. `undefined` means never: outside a window, and once it has closed.
 */
export const nextClockDelay = (span: SharingWindow | null, tick: boolean, now: number): number | undefined => {
	if (span?.startedAt == null) {
		return undefined
	}
	if (Number(span.startedAt) > now) {
		return Number(span.startedAt) - now + 50
	}
	const left = span.expiresAt == null ? 0 : Number(span.expiresAt) - now
	if (left <= 0) {
		return undefined
	}
	return tick ? Math.min(1000, left) : left + 50
}

/**
 * The hook's `useClock(span, tick)` as a Stream of epoch milliseconds: the time now, then again each time the window
 * opens or closes, and every second while `tick` drives a countdown. Outside a window it emits once. Key the
 * Subscription on the window's two instants and `tick`, as the hook's query was keyed; `null` keys are no window.
 */
export const sharingClockStream = (input: {
	readonly startedAt: string | null
	readonly expiresAt: string | null
	readonly tick: boolean
}): Stream.Stream<number> => {
	const span: SharingWindow = { startedAt: bigintOrNull(input.startedAt), expiresAt: bigintOrNull(input.expiresAt) }
	return Stream.unfold<number | null, number, never, never>(null, (previous) =>
		Effect.gen(function* () {
			if (previous !== null) {
				const delay = nextClockDelay(span, input.tick, previous)
				if (delay === undefined) {
					return undefined
				}
				yield* Effect.sleep(Duration.millis(delay))
			}
			const now = yield* Clock.currentTimeMillis
			return [now, now] as const
		}),
	)
}

// `usePromptSharing(session)`'s clock window: none unless somebody is on the list. Its clock ticks (`tick: true`).
export const promptSharingKeys = (
	session: Pick<
		Session,
		'multiplayer_prompting_user_ids' | 'multiplayer_prompting_started_at' | 'multiplayer_prompting_expires_at'
	>,
): { startedAt: string | null; expiresAt: string | null } =>
	(session.multiplayer_prompting_user_ids ?? []).length > 0
		? sharingWindowKeys(session)
		: { startedAt: null, expiresAt: null }

// The rest of `usePromptSharing(session)`: who the creator lets prompt and how long is left, at `now` from the clock
// (a Subscription on `sharingClockStream({ ...promptSharingKeys(session), tick: true })`).
export const promptSharingOf = (
	session: Pick<
		Session,
		'multiplayer_prompting_user_ids' | 'multiplayer_prompting_started_at' | 'multiplayer_prompting_expires_at'
	>,
	now: number,
) => {
	const userIds = session.multiplayer_prompting_user_ids ?? []
	const expiresAt = session.multiplayer_prompting_expires_at
	const active = isMultiplayerPromptingActive(userIds, session.multiplayer_prompting_started_at, expiresAt, now)
	return {
		userIds,
		active,
		left: active && expiresAt !== null ? formatMultiplayerPromptingCountdown(expiresAt, now) : null,
	}
}

// `useMemberName()`'s function, over the `membersMap` of `orgMembersStream()` (useOrgMembers.ui).
export const memberNameIn =
	(membersMap: ReadonlyMap<string, OrgMember>) =>
	(userId: string | null | undefined): string =>
		memberName(userId ? membersMap.get(userId) : undefined)

/**
 * `useSessionAccess(session).canManageSession` as a Stream. Only the creator manages a session, so it needs the user, the
 * task's ACLs and three fields of the session, and neither the clock nor the organization's setting. Key the Subscription on
 * `[session.task_id ?? null, session.resource_owner_user_id, session.created_by]`.
 */
export const canManageSessionStream = (
	taskId: string | null,
	resourceOwnerUserId: string,
	createdBy: string,
): Stream.Stream<boolean> => {
	const session = { task_id: taskId, resource_owner_user_id: resourceOwnerUserId, created_by: createdBy }
	return signedInTaskPermissionsStream(sessionTaskOf(session)).pipe(
		Stream.map(
			({ userId, permissions }) =>
				sessionPermissionsOf(session, userId, permissions.effectivePermission, true, 0).canManageSession,
		),
		Stream.changes,
	)
}
