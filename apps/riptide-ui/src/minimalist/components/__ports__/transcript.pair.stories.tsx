import { Island } from '@humanlayer/ui/effect-ui/Island'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useRef, useState } from 'react'

import { SyncContext } from '@/components/providers/SyncContext'
import { SyncBridge } from '@/effect-ui/bridge-keys'
import { useMountEffect } from '@/hooks/useMountEffect'
import { Transcript } from '@/minimalist/components/Transcript'
import { UiProvider } from '@/minimalist/lib/ui-state'
import '@/minimalist/styles.css'

import { TRANSCRIPT_TURNS, TranscriptDemo } from './transcript.pair.ui'

const meta = { title: 'Ports/Transcript', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const emptyCollection = () =>
	createCollection<{ id: string }, string>({
		id: `transcript-${crypto.randomUUID()}`,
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

function WithSync({ children }: { children: ReactNode }) {
	const [sync] = useState(() => ({
		tasksCollection: emptyCollection(),
		sessionsCollection: emptyCollection(),
		artifactsCollection: emptyCollection(),
		artifactsMetadataCollection: emptyCollection(),
		artifactCommentsCollection: emptyCollection(),
	}))
	// The preview's publisher stages the real sync again whenever auth changes: this renders after it and stages the story's.
	useAuth()
	// SAFETY: a story: the React and ported parts read only the collections staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	return <SyncContext.Provider value={sync as never}>{children}</SyncContext.Provider>
}

// Opens the first "Worked for" row, as a reader would by clicking.
const OpenWorked = ({ children }: { children: ReactNode }) => {
	const host = useRef<HTMLDivElement>(null)
	useMountEffect(() => {
		const timer = window.setTimeout(() => host.current?.querySelector<HTMLButtonElement>('button.worked')?.click(), 500)
		return () => window.clearTimeout(timer)
	})
	return <div ref={host}>{children}</div>
}

const Frame = ({ children }: { children: ReactNode }) => (
	<div className="minimalist-ui" style={{ width: 720, minHeight: 200, position: 'relative', padding: 16 }}>
		<UiProvider>
			<WithSync>{children}</WithSync>
		</UiProvider>
	</div>
)

const noop = () => undefined

const ReactTranscript = ({ running }: { running: boolean }) => (
	<div className="transcript-demo">
		<Transcript
			turns={running ? TRANSCRIPT_TURNS.slice(0, 1) : TRANSCRIPT_TURNS}
			running={running}
			multiplayer
			onFork={noop}
			onOpen={noop}
		/>
	</div>
)

export const ReactCollapsed: Story = {
	render: () => (
		<Frame>
			<ReactTranscript running={false} />
		</Frame>
	),
}
export const PortCollapsed: Story = {
	render: () => (
		<Frame>
			<Island component={TranscriptDemo} props={{ running: false }} />
		</Frame>
	),
}

export const ReactOpened: Story = {
	render: () => (
		<Frame>
			<OpenWorked>
				<ReactTranscript running={false} />
			</OpenWorked>
		</Frame>
	),
}
export const PortOpened: Story = {
	render: () => (
		<Frame>
			<OpenWorked>
				<Island component={TranscriptDemo} props={{ running: false }} />
			</OpenWorked>
		</Frame>
	),
}

export const ReactStarting: Story = {
	render: () => (
		<Frame>
			<ReactTranscript running />
		</Frame>
	),
}
export const PortStarting: Story = {
	render: () => (
		<Frame>
			<Island component={TranscriptDemo} props={{ running: true }} />
		</Frame>
	),
}
