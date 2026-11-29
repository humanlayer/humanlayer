import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { QueryClient } from '@tanstack/query-core'
import { useAuth } from '@workos-inc/authkit-react'
import { useState } from 'react'

import { ApiBridge, AuthBridge, QueryClientBridge } from '@/effect-ui/bridge-keys'

import { WiredMobileTaskOwnerControl } from '../WiredMobileTaskOwnerControl'
import { ReactWiredMobileTaskOwnerControl } from './ReactWiredMobileTaskOwnerControl.reference'

const meta = {
	title: 'Ports/WiredMobileTaskOwnerControl',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="w-80 border border-border bg-background">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const OWNER_ID = 'owner-user-1'
const MEMBER = { id: OWNER_ID, email: 'ada@example.com', firstName: 'Ada', lastName: 'Lovelace' }

function PortControl({ viewerId, withMember }: { viewerId: string; withMember: boolean }) {
	const [queryClient] = useState(() => new QueryClient())
	const [api] = useState(() => {
		const members = withMember ? [MEMBER] : []
		const list = (key: string) => ({ queryOptions: () => ({ queryKey: [key], queryFn: async () => ({ members }) }) })
		return { queryClient: { organization: { members: { list: list('members'), listActive: list('active-members') } } } }
	})
	// The preview's publisher stages the real bridges again whenever auth changes: this renders after it and stages the story's.
	useAuth()
	// SAFETY: a story: the port reads only the user's id, role and roles of the auth.
	stageBridge(AuthBridge, { user: { id: viewerId }, role: 'member', roles: [] } as never)
	// SAFETY: a story: the port reads only the members queries of the API.
	stageBridge(ApiBridge, api as never)
	stageBridge(QueryClientBridge, queryClient)
	return <WiredMobileTaskOwnerControl taskId="task-1" taskName="A task" resourceOwnerUserId={OWNER_ID} />
}

const react = (canReassignOwner: boolean, withMember: boolean): Story => ({
	render: () => (
		<ReactWiredMobileTaskOwnerControl
			ownerFullName={withMember ? 'Ada Lovelace' : OWNER_ID.slice(0, 8)}
			ownerInitials={withMember ? 'AL' : '?'}
			profilePictureUrl={undefined}
			canReassignOwner={canReassignOwner}
		/>
	),
})

export const ReactOwner = react(true, true)
export const PortOwner = { render: () => <PortControl viewerId={OWNER_ID} withMember /> } satisfies Story
export const ReactOtherUser = react(false, true)
export const PortOtherUser = { render: () => <PortControl viewerId="someone-else" withMember /> } satisfies Story
export const ReactUnknownOwner = react(true, false)
export const PortUnknownOwner = { render: () => <PortControl viewerId={OWNER_ID} withMember={false} /> } satisfies Story
