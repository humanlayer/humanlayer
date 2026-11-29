import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import type { OrgMember } from '@/hooks/useOrgMembers'

import { MultiplayerPromptingDialog } from '../MultiplayerPromptingDialog'
import { MultiplayerPromptingDialog as MultiplayerPromptingDialogUi } from '../MultiplayerPromptingDialog.ui'

const meta = { title: 'Ports/MultiplayerPromptingDialog', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const members: OrgMember[] = [
	{ id: 'u1', email: 'ada@example.com', firstName: 'Ada', lastName: 'Lovelace' },
	{ id: 'u2', email: 'grace@example.com', firstName: 'Grace', lastName: 'Hopper' },
	{ id: 'u3', email: 'linus@example.com' },
	{ id: 'u4', email: 'margaret@example.com', firstName: 'Margaret', lastName: 'Hamilton' },
]

interface DialogState {
	currentUserIds: string[]
	activeLabel?: string
	initialDuration: '15m' | '30m' | '1h' | '2h' | '1d' | 'unlimited'
	isPending?: boolean
}

const reactDialog = (state: DialogState) => (
	<MultiplayerPromptingDialog
		open
		onOpenChange={() => {}}
		members={members}
		onSave={() => {}}
		onEnd={() => {}}
		{...state}
	/>
)

const portDialog = (state: DialogState) => (
	<Island
		component={MultiplayerPromptingDialogUi}
		props={{ open: true, members, ...state }}
		onEmit={() => {}}
	/>
)

const pair = (name: string, state: DialogState): Record<string, Story> => ({
	[`React${name}`]: { render: () => reactDialog(state) },
	[`Port${name}`]: { render: () => portDialog(state) },
})

const stories = {
	...pair('Fresh', { currentUserIds: [], initialDuration: '1h' }),
	...pair('Active', { currentUserIds: ['u1', 'u3'], activeLabel: '42m left', initialDuration: '30m' }),
	...pair('Pending', { currentUserIds: ['u2'], activeLabel: '3h left', initialDuration: 'unlimited', isPending: true }),
}

export const ReactFresh = stories.ReactFresh!
export const PortFresh = stories.PortFresh!
export const ReactActive = stories.ReactActive!
export const PortActive = stories.PortActive!
export const ReactPending = stories.ReactPending!
export const PortPending = stories.PortPending!
