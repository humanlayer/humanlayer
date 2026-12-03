import { getMemberDisplayName, getMemberInitials } from '@humanlayer/ui/administration/member'
import { Stream } from 'effect'

import { apiQueryStream } from '@/effect-ui/query.ui'

export interface OrgMember {
	id: string
	email: string
	firstName?: string
	lastName?: string
	profilePictureUrl?: string
}

/**
 * An {@link OrgMember} with the display fields every caller derives — name,
 * initials, avatar — resolved once through the canonical helpers so no call
 * site re-implements `firstName + lastName || email`.
 */
export interface ResolvedMember extends OrgMember {
	displayName: string
	initials: string
	avatarUrl?: string
}

export function resolveMember(member: OrgMember): ResolvedMember {
	return {
		...member,
		displayName: getMemberDisplayName(member, member.email),
		initials: getMemberInitials(member),
		avatarUrl: member.profilePictureUrl,
	}
}

// `useOrgMembers()` as a Stream of its value; the Model field holds `opaque<OrgMembersState>()`.
//   Subscription.make('org-members', orgMembersStream().pipe(Stream.map(ChangedOrgMembers)))
// `memberFor(state, id)` replaces the hook's `memberFor(id)`.
export interface OrgMembersState {
	readonly membersMap: Map<string, OrgMember>
	readonly members: ResolvedMember[]
	// `userId → { displayName, avatarUrl }`, in the shape the artifact comment controller and comment threads consume.
	readonly identityMap: Map<string, { displayName?: string; avatarUrl?: string }>
	readonly isLoading: boolean
}

export const orgMembersStream = (): Stream.Stream<OrgMembersState> =>
	apiQueryStream(({ queryClient }) =>
		queryClient.organization.members.list.queryOptions({
			input: {},
			staleTime: 300_000, // 5 min
			refetchInterval: 300_000, // 5 min
		}),
	).pipe(
		Stream.map((query) => {
			const membersMap = new Map<string, OrgMember>()
			if (query.data?.members) {
				for (const member of query.data.members) {
					membersMap.set(member.id, member)
				}
			}
			const members = Array.from(membersMap.values(), resolveMember)
			const identityMap = new Map<string, { displayName?: string; avatarUrl?: string }>()
			for (const member of members) {
				identityMap.set(member.id, { displayName: member.displayName, avatarUrl: member.avatarUrl })
			}
			return { membersMap, members, identityMap, isLoading: query.isLoading }
		}),
	)

// Resolve a WorkOS user id (`user_…`) to display fields, or `undefined` if unknown.
export const memberFor = (state: Pick<OrgMembersState, 'membersMap'>, id: string): ResolvedMember | undefined => {
	const member = state.membersMap.get(id)
	return member ? resolveMember(member) : undefined
}
