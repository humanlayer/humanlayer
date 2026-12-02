import { Stream } from 'effect'

import { apiQueryStream } from '@/effect-ui/query.ui'

export interface OrgMember {
	id: string
	email: string
	firstName?: string
	lastName?: string
	profilePictureUrl?: string
}

// `useOrgMembers()` as a Stream of `{ membersMap, isLoading }`; the Model field holds `opaque<OrgMembersState>()`.
//   Subscription.make('org-members', orgMembersStream().pipe(Stream.map(ChangedOrgMembers)))
export interface OrgMembersState {
	readonly membersMap: Map<string, OrgMember>
	readonly isLoading: boolean
}

export const orgMembersStream = (): Stream.Stream<OrgMembersState> =>
	apiQueryStream(({ queryClient }) =>
		queryClient.organization.members.list.queryOptions({
			input: {},
			staleTime: 0,
			refetchOnMount: 'always',
			refetchInterval: 900_000, // 15 min
		}),
	).pipe(
		Stream.map((query) => {
			const membersMap = new Map<string, OrgMember>()
			if (query.data?.members) {
				for (const member of query.data.members) {
					membersMap.set(member.id, member)
				}
			}
			return { membersMap, isLoading: query.isLoading }
		}),
	)

// `useActiveOrgMembers()` as a Stream of `{ members, isLoading }`.
export const activeOrgMembersStream = () =>
	apiQueryStream(({ queryClient }) =>
		queryClient.organization.members.listActive.queryOptions({
			input: {},
			staleTime: 900_000,
			refetchInterval: 900_000,
		}),
	).pipe(Stream.map((query) => ({ members: query.data?.members ?? [], isLoading: query.isLoading })))
