import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react'
import { createCollection } from '@tanstack/db'
import { type ReactNode, useRef, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useMountEffect } from '@/hooks/useMountEffect'
import { type DocContext, ResolvedThreads, ThreadCard } from '@/minimalist/components/DocThread'
import type { Thread } from '@/minimalist/lib/artifact-comments'
import { MinimalistPortalContext } from '@/minimalist/lib/portal'
import { UiProvider } from '@/minimalist/lib/ui-state'
import '@/minimalist/styles.css'

import { ReactResolvedThreads, ReactThreadCard } from './ReactDocThread.reference'

const meta = { title: 'Ports/DocThread', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const REPLY_DRAFT = 'comment:reply:root'

const Frame = ({ children, draft }: { children: ReactNode; draft?: string }) => {
	const [portal, setPortal] = useState<HTMLDivElement | null>(null)
	// A draft is the one thing a thread reads from storage when it opens.
	const [ready] = useState(() => {
		sessionStorage.clear()
		if (draft) {
			sessionStorage.setItem(REPLY_DRAFT, JSON.stringify(draft))
		}
		return true
	})
	return (
		<div className="minimalist-ui" style={{ width: 480, height: 420, position: 'relative' }}>
			<MinimalistPortalContext.Provider value={portal}>
				<UiProvider>{ready ? <div style={{ padding: 16 }}>{children}</div> : null}</UiProvider>
			</MinimalistPortalContext.Provider>
			<div ref={setPortal} />
		</div>
	)
}

// Clicks the button the selector names once the tree has drawn, in the React and the port stories alike.
function OpenOnMount({ children, selector }: { children: ReactNode; selector: string }) {
	const host = useRef<HTMLDivElement>(null)
	useMountEffect(() => {
		const timer = setTimeout(() => host.current?.querySelector<HTMLElement>(selector)?.click(), 400)
		return () => clearTimeout(timer)
	})
	return <div ref={host}>{children}</div>
}

const collectionOf = <Row extends { id: string }>(rows: Row[]) =>
	createCollection<Row, string>({
		id: `doc-thread-${crypto.randomUUID()}`,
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

const sessionRow = {
	id: 'session-1',
	task_id: 'task-1',
	status: 'idle',
	archived: false,
	created_at: 1_700_000_000_000n,
	title: null,
	summary: null,
	working_directory: '/home/me/app',
}

function WithSync({ children, port = false }: { children: ReactNode; port?: boolean }) {
	const [sync] = useState(() => ({
		sessionsCollection: collectionOf([sessionRow]),
		artifactCommentsCollection: collectionOf([]),
	}))
	const internal = { confirmTx: { artifactComments: () => Promise.resolve() } }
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

const comment = (id: string, text: string, replyTo: string | null, agent = false) =>
	({
		id,
		content_text: text,
		created_at: 1_700_000_000_000n,
		created_by_agent: agent,
		created_by_user_id: agent ? 'user-2' : 'user-1',
		anonymous_guest_name: null,
		reply_to_comment_id: replyTo,
	}) as never

const thread: Thread = {
	root: comment('root', 'Why does this step wait for the migration?', null),
	replies: [comment('reply', 'It reads the new column, so it has to run after.', 'root', true)],
	block: 0,
	quote: 'wait for the migration before the deploy',
	span: null,
}

const resolved: Thread = {
	root: comment('done', 'Rename this heading.', null),
	replies: [comment('done-reply', 'Renamed.', 'done', true)],
	block: 1,
	quote: null,
	span: null,
}

const doc: DocContext = {
	task: { id: 'task-1', resource_owner_user_id: 'user-1' },
	artifactId: 'artifact-1',
	fileName: 'plan.md',
	sessionId: 'session-1',
}

export const ReactThread: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<ReactThreadCard thread={thread} doc={doc} />
			</WithSync>
		</Frame>
	),
}
export const PortThread: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<ThreadCard thread={thread} doc={doc} />
			</WithSync>
		</Frame>
	),
}

export const ReactThreadFocused: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<ReactThreadCard thread={thread} doc={doc} focus={{ comment: 'root' }} />
			</WithSync>
		</Frame>
	),
}
export const PortThreadFocused: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<ThreadCard thread={thread} doc={doc} focus={{ comment: 'root' }} />
			</WithSync>
		</Frame>
	),
}

export const ReactThreadDraft: Story = {
	render: () => (
		<Frame draft="Not sent yet">
			<WithSync>
				<ReactThreadCard thread={thread} doc={doc} />
			</WithSync>
		</Frame>
	),
}
export const PortThreadDraft: Story = {
	render: () => (
		<Frame draft="Not sent yet">
			<WithSync port>
				<ThreadCard thread={thread} doc={doc} />
			</WithSync>
		</Frame>
	),
}

export const ReactThreadMenu: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<OpenOnMount selector="button.amore">
					<ReactThreadCard thread={thread} doc={doc} />
				</OpenOnMount>
			</WithSync>
		</Frame>
	),
}
export const PortThreadMenu: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<OpenOnMount selector="button.amore">
					<ThreadCard thread={thread} doc={doc} />
				</OpenOnMount>
			</WithSync>
		</Frame>
	),
}

export const ReactResolvedClosed: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<ReactResolvedThreads threads={[resolved]} doc={doc} />
			</WithSync>
		</Frame>
	),
}
export const PortResolvedClosed: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<ResolvedThreads threads={[resolved]} doc={doc} />
			</WithSync>
		</Frame>
	),
}

export const ReactResolvedOpen: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<OpenOnMount selector="button.linkbtn">
					<ReactResolvedThreads threads={[resolved]} doc={doc} />
				</OpenOnMount>
			</WithSync>
		</Frame>
	),
}
export const PortResolvedOpen: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<OpenOnMount selector="button.linkbtn">
					<ResolvedThreads threads={[resolved]} doc={doc} />
				</OpenOnMount>
			</WithSync>
		</Frame>
	),
}
