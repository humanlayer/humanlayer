import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react'
import { createCollection } from '@tanstack/db'
import { type ReactNode, useRef, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useMountEffect } from '@/hooks/useMountEffect'
import { AddButton, AttachmentChips, ContextMeter } from '@/minimalist/components/ComposerControls'
import { IssueDialog } from '@/minimalist/components/IssueDialog'
import { NextStepCard } from '@/minimalist/components/NextStepCard'
import { PromptAccessDialog } from '@/minimalist/components/PromptAccessDialog'
import { QueueHeader, QueuedMessage } from '@/minimalist/components/QueuedMessage'
import { MinimalistPortalContext } from '@/minimalist/lib/portal'
import { UiProvider } from '@/minimalist/lib/ui-state'
import type { Attachment, ComposerAttachments } from '@/minimalist/lib/use-attachments'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import '@/minimalist/styles.css'

import { ReactAddButton, ReactAttachmentChips, ReactContextMeter } from './ReactComposerControls.reference'
import { ReactIssueDialog } from './ReactIssueDialog.reference'
import { ReactNextStepCard } from './ReactNextStepCard.reference'
import { ReactPromptAccessDialog, ReactSharingPill } from './ReactPromptAccessDialog.reference'
import { ReactQueueHeader, ReactQueuedMessage } from './ReactQueuedMessage.reference'
import { AttachmentChipsDemo } from './batch-l3-13.pair.ui'
import { SharingPill } from '../PromptAccessDialog.ui'

const meta = { title: 'Ports/BatchL313', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const Frame = ({ children }: { children: ReactNode }) => {
	const [portal, setPortal] = useState<HTMLDivElement | null>(null)
	return (
		<div className="minimalist-ui" style={{ width: 640, height: 420, position: 'relative' }}>
			<MinimalistPortalContext.Provider value={portal}>
				<UiProvider>{children}</UiProvider>
			</MinimalistPortalContext.Provider>
			<div ref={setPortal} />
		</div>
	)
}

// Clicks the first button once the tree has drawn, in the React and the port stories alike, so the menu is in the shot.
function OpenOnMount({ children, label }: { children: ReactNode; label: string }) {
	const host = useRef<HTMLDivElement>(null)
	useMountEffect(() => {
		const timer = setTimeout(() => host.current?.querySelector<HTMLElement>(`button[aria-label="${label}"]`)?.click(), 200)
		return () => clearTimeout(timer)
	})
	return (
		<div ref={host} style={{ paddingTop: 260 }}>
			{children}
		</div>
	)
}

const attachments = {
	files: [
		{ id: 'a', file: new File(['x'], 'notes.md'), status: 'ready' },
		{ id: 'b', file: new File(['x'], 'report.pdf'), status: 'uploading' },
		{ id: 'c', file: new File(['x'], 'broken.png'), status: 'failed' },
	] satisfies Attachment[],
	add: () => {},
	retry: () => {},
	remove: () => {},
} as unknown as ComposerAttachments

export const ReactChips: Story = {
	render: () => (
		<Frame>
			<ReactAttachmentChips attachments={attachments} disabled={false} />
		</Frame>
	),
}
export const PortChips: Story = {
	render: () => (
		<Frame>
			<Island component={AttachmentChipsDemo} props={{ files: attachments.files, disabled: false }} />
		</Frame>
	),
}

const multiplayer = { active: true, detail: '2 teammates can prompt · 42m left', disabled: false, onSelect: () => {} }
export const ReactAddMenu: Story = {
	render: () => (
		<Frame>
			<OpenOnMount label="Open composer options">
				<ReactAddButton attachments={attachments} disabled={false} onAddIssue={undefined} multiplayer={multiplayer} />
			</OpenOnMount>
		</Frame>
	),
}
export const PortAddMenu: Story = {
	render: () => (
		<Frame>
			<OpenOnMount label="Open composer options">
				<AddButton attachments={attachments} disabled={false} onAddIssue={undefined} multiplayer={multiplayer} />
			</OpenOnMount>
		</Frame>
	),
}
export const ReactAddIdle: Story = {
	render: () => (
		<Frame>
			<ReactAddButton attachments={attachments} disabled onAddIssue={undefined} />
		</Frame>
	),
}
export const PortAddIdle: Story = {
	render: () => (
		<Frame>
			<AddButton attachments={attachments} disabled onAddIssue={undefined} />
		</Frame>
	),
}

const usage = { percent: 84, tokens: 168000, limit: 200000 }
export const ReactContext: Story = {
	render: () => (
		<Frame>
			<OpenOnMount label="Context 84% used">
				<ReactContextMeter usage={usage} running={false} disabled={false} onCompact={() => {}} />
			</OpenOnMount>
		</Frame>
	),
}
export const PortContext: Story = {
	render: () => (
		<Frame>
			<OpenOnMount label="Context 84% used">
				<ContextMeter usage={usage} running={false} disabled={false} onCompact={() => {}} />
			</OpenOnMount>
		</Frame>
	),
}

export const ReactQueue: Story = {
	render: () => (
		<Frame>
			<ReactQueueHeader count={2} ownerId="owner" />
			<ReactQueuedMessage sessionId="s" message={{ id: 'm1', content: 'Then run the tests again' }} disabled={false} />
		</Frame>
	),
}
export const PortQueue: Story = {
	render: () => (
		<Frame>
			<QueueHeader count={2} ownerId="owner" />
			<QueuedMessage sessionId="s" message={{ id: 'm1', content: 'Then run the tests again' }} disabled={false} />
		</Frame>
	),
}

const collectionOf = <Row extends { id: string }>(rows: Row[]) =>
	createCollection<Row, string>({
		id: `batch-l3-13-${crypto.randomUUID()}`,
		getKey: (row) => row.id,
		startSync: true,
		sync: {
			sync: ({ begin, write, commit, markReady }) => {
				begin()
				for (const row of rows) {
					write({ type: 'insert', value: row })
				}
				commit()
				markReady()
			},
		},
	})

// What the cards read of the sync context: empty collections.
const useStagedSync = () => {
	const [sync] = useState(() => ({
		sessionsCollection: collectionOf([]),
		taskOrganizationAclsCollection: collectionOf([]),
		taskUserAclsCollection: collectionOf([]),
	}))
	return sync
}

const session = {
	id: 'session-1',
	task_id: 'task-1',
	host_id: 'host',
	created_by: 'owner',
	resource_owner_user_id: 'owner',
	working_directory: '/repo',
	created_at: 0n,
	multiplayer_prompting_user_ids: ['u1'],
	multiplayer_prompting_started_at: 1n,
	multiplayer_prompting_expires_at: null,
	next_step_suggestions: [
		{
			parsedAt: 0,
			extraction: {
				type: 'next_step_found',
				nextStepPrompt: 'use the rpi:create-plan skill for the task',
				nextStepSummary: 'Proceed to the plan',
				nextStepType: 'create-plan',
				taskReference: 'task',
			},
		},
	],
	// SAFETY: a story: these components read only the columns above.
} as never
const task = { id: 'task-1', workspace_id: null }
// SAFETY: a story: the card reads only `online`.
const host = { online: true } as never

function WithSync({ children, port = false }: { children: ReactNode; port?: boolean }) {
	const sync = useStagedSync()
	const internal = { confirmTx: { sessions: () => Promise.resolve() } }
	if (port) {
		// SAFETY: a story: the ports read only the collections staged above.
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

export const ReactNextStep: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<ReactNextStepCard session={session} task={task} host={host} />
			</WithSync>
		</Frame>
	),
}
export const PortNextStep: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<NextStepCard session={session} task={task} host={host} />
			</WithSync>
		</Frame>
	),
}

export const ReactShareDialog: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<ReactPromptAccessDialog session={session} onClose={() => {}} />
			</WithSync>
		</Frame>
	),
}
export const PortShareDialog: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<PromptAccessDialog session={session} onClose={() => {}} />
			</WithSync>
		</Frame>
	),
}

export const ReactPill: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<ReactSharingPill session={session} />
			</WithSync>
		</Frame>
	),
}
export const PortPill: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<Island component={SharingPill} props={{ session }} />
			</WithSync>
		</Frame>
	),
}

export const ReactIssueLinear: Story = {
	render: () => (
		<Frame>
			<ReactIssueDialog provider="linear" projectRepository={null} onAttach={() => {}} onClose={() => {}} />
		</Frame>
	),
}
export const PortIssueLinear: Story = {
	render: () => (
		<Frame>
			<IssueDialog provider="linear" projectRepository={null} onAttach={() => {}} onClose={() => {}} />
		</Frame>
	),
}
export const ReactIssueGithub: Story = {
	render: () => (
		<Frame>
			<ReactIssueDialog provider="github" projectRepository="acme/app" onAttach={() => {}} onClose={() => {}} />
		</Frame>
	),
}
export const PortIssueGithub: Story = {
	render: () => (
		<Frame>
			<IssueDialog provider="github" projectRepository="acme/app" onAttach={() => {}} onClose={() => {}} />
		</Frame>
	),
}
