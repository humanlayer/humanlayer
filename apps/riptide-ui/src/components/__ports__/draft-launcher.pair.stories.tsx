import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'

import type { ExistingDraft } from '../DraftLauncher'
import { DraftLauncher as DraftLauncherPort } from '../DraftLauncher.ui'
import { ReactDraftLauncher } from './ReactDraftLauncher.reference'

const meta = { title: 'Ports/DraftLauncher', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

type Variant = {
	existingDraft?: ExistingDraft
	initialPrompt?: string
	initialSlashCommand?: string
	initialTitle?: string
	initialWorkingDirectory?: string
}

const EXISTING_DRAFT: ExistingDraft = {
	id: '0198a1b2-0000-7000-8000-000000000001',
	task_id: null,
	title: 'Tidy the settings page',
	prompt: 'Group the notification toggles under one heading and fix the spacing.',
	working_directory: '/Users/dev/code/acme/web-app',
	host_id: null,
	model: null,
	provider: null,
	permissions_mode: 'accept_edits',
	coding_agent: 'claude',
}

// A story has no sync provider: the React launcher reads empty collections, and the port's bridge holds none, so both see no data.
// SAFETY: a story: nothing the launcher renders here reads a collection.
const SYNC = {} as never
// SAFETY: a story: the launch is not submitted, so no confirmation runs.
const SYNC_INTERNAL = { confirmTx: {} } as never

// The page's frame: a column that gives the launcher a height, as the app's layout does.
const Frame = ({ children }: { children: React.ReactNode }) => (
	<div className="flex h-[900px] w-[960px] flex-col border rounded bg-background font-mono">{children}</div>
)

function ReactLauncher({ variant }: { variant: Variant }) {
	return (
		<SyncContext.Provider value={SYNC}>
			<SyncInternalContext.Provider value={SYNC_INTERNAL}>
				<Frame>
					<ReactDraftLauncher
						existingDraft={variant.existingDraft ?? null}
						draftId={variant.existingDraft?.id}
						taskId={undefined}
						initialPrompt={variant.initialPrompt}
						initialSlashCommand={variant.initialSlashCommand}
						initialTitle={variant.initialTitle}
						initialWorkingDirectory={variant.initialWorkingDirectory}
					/>
				</Frame>
			</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

function PortLauncher({ variant }: { variant: Variant }) {
	return (
		<Frame>
			<Island
				component={DraftLauncherPort}
				props={{
					existingDraft: variant.existingDraft ?? null,
					draftId: variant.existingDraft?.id,
					taskId: undefined,
					initialPrompt: variant.initialPrompt,
					initialSlashCommand: variant.initialSlashCommand,
					initialTitle: variant.initialTitle,
					initialWorkingDirectory: variant.initialWorkingDirectory,
				}}
			/>
		</Frame>
	)
}

const EMPTY: Variant = {}
const PREFILLED: Variant = {
	initialPrompt: 'Fix the flaky login test',
	initialTitle: 'Fix login test',
	initialWorkingDirectory: '/Users/dev/code/acme/web-app',
}
const SLASH_COMMAND: Variant = {
	initialSlashCommand: '/rpi:create-plan',
	initialPrompt: 'use the rpi:create-plan skill for the billing page',
}
const DRAFT: Variant = { existingDraft: EXISTING_DRAFT }

export const ReactEmpty: Story = { render: () => <ReactLauncher variant={EMPTY} /> }
export const PortEmpty: Story = { render: () => <PortLauncher variant={EMPTY} /> }
export const ReactPrefilled: Story = { render: () => <ReactLauncher variant={PREFILLED} /> }
export const PortPrefilled: Story = { render: () => <PortLauncher variant={PREFILLED} /> }
export const ReactSlashCommand: Story = { render: () => <ReactLauncher variant={SLASH_COMMAND} /> }
export const PortSlashCommand: Story = { render: () => <PortLauncher variant={SLASH_COMMAND} /> }
export const ReactExistingDraft: Story = { render: () => <ReactLauncher variant={DRAFT} /> }
export const PortExistingDraft: Story = { render: () => <PortLauncher variant={DRAFT} /> }
