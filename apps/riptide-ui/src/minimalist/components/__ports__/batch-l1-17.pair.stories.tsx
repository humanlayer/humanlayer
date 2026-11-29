import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react'
import { type ReactNode, useRef, useState } from 'react'

import { useMountEffect } from '@/hooks/useMountEffect'
import { BetaBanner } from '@/minimalist/components/BetaBanner'
import { ChangedFileTree } from '@/minimalist/components/ChangedFileTree'
import { CopyButton } from '@/minimalist/components/CopyButton'
import { Dialog } from '@/minimalist/components/Dialog'
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '@/minimalist/components/Menu'
import { Toast } from '@/minimalist/components/Toast'
import { MinimalistPortalContext } from '@/minimalist/lib/portal'
import { UiProvider, useUi } from '@/minimalist/lib/ui-state'
import '@/minimalist/styles.css'

import { ReactBetaBanner } from './ReactBetaBanner.reference'
import { ReactChangedFileTree } from './ReactChangedFileTree.reference'
import { ReactCopyButton } from './ReactCopyButton.reference'
import { ReactToast } from './ReactToast.reference'
import { DialogDemo, MenuDemo } from './batch-l1-17.pair.ui'

const meta = { title: 'Ports/BatchL17', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const Frame = ({ children, dark = false }: { children: ReactNode; dark?: boolean }) => {
	const [portal, setPortal] = useState<HTMLDivElement | null>(null)
	return (
		<div className={`minimalist-ui${dark ? ' dark' : ''}`} style={{ width: 640, height: 360, position: 'relative' }}>
			<MinimalistPortalContext.Provider value={portal}>
				<UiProvider>{children}</UiProvider>
			</MinimalistPortalContext.Provider>
			<div ref={setPortal} />
		</div>
	)
}

// BetaBanner: the adapter is the port, the reference is the React original.
export const ReactBeta: Story = {
	render: () => (
		<Frame>
			<ReactBetaBanner />
		</Frame>
	),
}
export const PortBeta: Story = {
	render: () => (
		<Frame>
			<BetaBanner />
		</Frame>
	),
}

const CopyRow = ({ Button }: { Button: typeof CopyButton }) => (
	<div style={{ padding: 16, display: 'flex', gap: 8 }}>
		<Button label="Copy message" text={() => 'hello'} />
		<Button className="iconbtn" label="Copy queued message" text={() => 'hello'} />
	</div>
)
export const ReactCopy: Story = {
	render: () => (
		<Frame>
			<CopyRow Button={ReactCopyButton} />
		</Frame>
	),
}
export const PortCopy: Story = {
	render: () => (
		<Frame>
			<CopyRow Button={CopyButton} />
		</Frame>
	),
}

function SeedToast({ children }: { children: ReactNode }) {
	const { showToast } = useUi()
	useMountEffect(() => showToast('Task unarchived', { label: 'Undo', run: () => {} }))
	return children
}
export const ReactToastShown: Story = {
	render: () => (
		<Frame>
			<SeedToast>
				<ReactToast />
			</SeedToast>
		</Frame>
	),
}
export const PortToastShown: Story = {
	render: () => (
		<Frame>
			<SeedToast>
				<Toast />
			</SeedToast>
		</Frame>
	),
}

const files = [
	{ id: 'a', repoId: 'repo', path: 'src/app.ts', changeType: 'modified' },
	{ id: 'b', repoId: 'repo', path: 'src/lib/util.ts', changeType: 'added' },
	{ id: 'c', repoId: 'repo', path: 'README.md', changeType: 'deleted' },
] as const
const treeProps = {
	// SAFETY: the tree reads only id, repoId, path and changeType of a row.
	files: files as never,
	selectedId: 'b',
	isViewed: (file: { id: string }) => file.id === 'a',
	commentCount: (file: { id: string }) => (file.id === 'c' ? 2 : 0),
	onSelect: () => {},
}
const TreeFrame = ({ children }: { children: ReactNode }) => (
	<Frame>
		<div style={{ display: 'flex', height: 300 }} className="changes-layout">
			{children}
		</div>
	</Frame>
)
export const ReactTree: Story = {
	render: () => (
		<TreeFrame>
			<ReactChangedFileTree {...treeProps} />
		</TreeFrame>
	),
}
export const PortTree: Story = {
	render: () => (
		<TreeFrame>
			<ChangedFileTree {...treeProps} />
		</TreeFrame>
	),
}

function ReactDialogStory({ busy, error }: { busy: boolean; error: string | null }) {
	return (
		<Dialog
			title="Rename task"
			description="Pick a name that says what the task is for."
			busy={busy}
			error={error}
			onClose={() => {}}
			onSubmit={() => {}}
		>
			<input aria-label="Rename task" defaultValue="Fix the login redirect" disabled={busy} />
			<div className="dialog-actions">
				<button type="button" className="btn" disabled={busy}>
					Cancel
				</button>
				<button type="submit" className="btn primary" disabled={busy}>
					{busy ? 'Saving…' : 'Save'}
				</button>
			</div>
		</Dialog>
	)
}
export const ReactDialogIdle: Story = {
	render: () => (
		<Frame>
			<ReactDialogStory busy={false} error={null} />
		</Frame>
	),
}
export const PortDialogIdle: Story = {
	render: () => (
		<Frame>
			<Island component={DialogDemo} props={{ busy: false, error: null }} />
		</Frame>
	),
}
export const ReactDialogError: Story = {
	render: () => (
		<Frame>
			<ReactDialogStory busy error="Could not save changes. Your text is still here. Try again." />
		</Frame>
	),
}
export const PortDialogError: Story = {
	render: () => (
		<Frame>
			<Island
				component={DialogDemo}
				props={{ busy: true, error: 'Could not save changes. Your text is still here. Try again.' }}
			/>
		</Frame>
	),
}

function ReactMenuStory({ placement }: { placement: 'above-start' | 'below-start' | 'below-end' | 'above-end' }) {
	const anchor = useRef<HTMLButtonElement>(null)
	const [open, setOpen] = useState(true)
	return (
		<div className="demo-menu-host">
			<button type="button" ref={anchor} title="More" aria-label="More for Acme" onClick={() => setOpen(true)}>
				<svg
					xmlns="http://www.w3.org/2000/svg"
					width="24"
					height="24"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					strokeWidth="1.6"
					strokeLinecap="round"
					strokeLinejoin="round"
					aria-hidden="true"
					className="lucide lucide-ellipsis i sm"
				>
					<circle cx="12" cy="12" r="1" />
					<circle cx="19" cy="12" r="1" />
					<circle cx="5" cy="12" r="1" />
				</svg>
			</button>
			<Menu anchor={anchor} open={open} onClose={() => setOpen(false)} placement={placement} width={220}>
				<MenuLabel>Project</MenuLabel>
				<MenuItem label="New task in project" onSelect={() => setOpen(false)} />
				<MenuItem
					label="Archive project"
					detail="Workspaces on your hosts are kept"
					onSelect={() => setOpen(false)}
				/>
				<MenuSeparator />
				<MenuItem label="Pinned" checked kbd="⇧⌘P" onSelect={() => setOpen(false)} />
				<MenuItem label="Unavailable" disabled />
			</Menu>
		</div>
	)
}
const MenuFrame = ({ children }: { children: ReactNode }) => (
	<Frame>
		<div style={{ padding: 120, display: 'flex', justifyContent: 'center' }}>{children}</div>
	</Frame>
)
export const ReactMenuBelow: Story = {
	render: () => (
		<MenuFrame>
			<ReactMenuStory placement="below-end" />
		</MenuFrame>
	),
}
export const PortMenuBelow: Story = {
	render: () => (
		<MenuFrame>
			<Island component={MenuDemo} props={{ placement: 'below-end' }} />
		</MenuFrame>
	),
}
export const ReactMenuAbove: Story = {
	render: () => (
		<MenuFrame>
			<ReactMenuStory placement="above-start" />
		</MenuFrame>
	),
}
export const PortMenuAbove: Story = {
	render: () => (
		<MenuFrame>
			<Island component={MenuDemo} props={{ placement: 'above-start' }} />
		</MenuFrame>
	),
}
