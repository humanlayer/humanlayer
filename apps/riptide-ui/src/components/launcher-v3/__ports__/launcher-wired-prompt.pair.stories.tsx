import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { useState } from 'react'

import { AuthBridge, SyncBridge } from '@/effect-ui/bridge-keys'

import { LauncherPrompt } from '../prompt/LauncherPrompt'
import { LauncherPromptWired } from '../prompt/LauncherPromptWired.ui'

const meta = {
	title: 'Ports/LauncherWiredPrompt',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="w-[720px] max-w-full bg-foreground/10 p-4">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const text = {
	type: 'doc',
	content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Fix the flaky login test in the launcher' }] }],
} as const

function emptyCollection() {
	return createCollection<{ id: string }, string>({
		id: `launcher-prompt-commands-${crypto.randomUUID()}`,
		getKey: (row) => row.id,
		startSync: true,
		sync: {
			sync: ({ begin, commit, markReady }) => {
				begin()
				commit()
				markReady()
			},
		},
	})
}

function PortPrompt({ prompt, disabled }: { prompt: typeof text | null; disabled?: boolean }) {
	const [collection] = useState(() => emptyCollection())
	// The preview's publisher stages the real auth again whenever it changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the port reads only the user's id of the auth.
	stageBridge(AuthBridge, { user: { id: 'user-1' } } as never)
	// SAFETY: a story: the port reads only the agent slash commands collection of the sync context.
	stageBridge(SyncBridge, { agentSlashCommandsCollection: collection } as never)
	return (
		<Island
			component={LauncherPromptWired}
			props={{ prompt, hostId: 'host-1', agent: 'claude', directory: '/Users/dev/code/humanlayer', disabled }}
		/>
	)
}

export const ReactEmpty: Story = {
	render: () => <LauncherPrompt prompt={null} onPromptChange={noop} onPromptBlur={noop} />,
}
export const PortEmpty: Story = { render: () => <PortPrompt prompt={null} /> }

export const ReactWithText: Story = {
	render: () => <LauncherPrompt prompt={text} onPromptChange={noop} onPromptBlur={noop} />,
}
export const PortWithText: Story = { render: () => <PortPrompt prompt={text} /> }

export const ReactDisabled: Story = {
	render: () => <LauncherPrompt prompt={text} disabled onPromptChange={noop} onPromptBlur={noop} />,
}
export const PortDisabled: Story = { render: () => <PortPrompt prompt={text} disabled /> }
