import { Island } from '@humanlayer/ui/effect-ui/Island'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'

import { UpdateProvider } from '@/hooks/use-update'
import MinimalistFrame from '@/minimalist/MinimalistFrame'

import { MinimalistFramePairDemo } from './minimalist-frame.pair.ui'

const meta = { title: 'Ports/MinimalistFrame', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const Sized = ({ children }: { children: ReactNode }) => (
	<div style={{ width: 760, height: 360, position: 'relative' }}>{children}</div>
)

const emptyCollection = () =>
	createCollection<{ id: string }, string>({
		id: `minimalist-frame-${crypto.randomUUID()}`,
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

// Without a signed-in user the frame has no hosts to report, so an empty collection is all it reads.
function WithSync({ children, port = false }: { children: ReactNode; port?: boolean }) {
	const [sync] = useState(() => ({ onlineHostsCollection: emptyCollection() }))
	// The preview's publisher stages the real sync again whenever auth changes: this renders after it and stages the story's.
	useAuth()
	const internal = {}
	if (port) {
		// SAFETY: a story: the port reads only the collection staged above.
		stageBridge(SyncBridge, sync as never)
		// SAFETY: as above.
		stageBridge(SyncInternalBridge, internal as never)
	}
	return (
		// SAFETY: a story: the React hooks read only what is staged above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>{children}</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

const page = (
	<main className="main">
		<div className="titlebar">
			<span className="title">Frame</span>
		</div>
	</main>
)

export const ReactFrame: Story = {
	render: () => (
		<Sized>
			<WithSync>
				<UpdateProvider>
					<MinimalistFrame>{page}</MinimalistFrame>
				</UpdateProvider>
			</WithSync>
		</Sized>
	),
}

export const PortFrame: Story = {
	render: () => (
		<Sized>
			<WithSync port>
				<Island component={MinimalistFramePairDemo} props={{}} />
			</WithSync>
		</Sized>
	),
}
