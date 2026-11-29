import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@humanlayer/ui/components/dialog'
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ReactNode } from 'react'

import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

import { type RepositoryDraft, RepositorySetupForm } from '../RepositorySetupForm'
import { ReactRepositorySetupForm } from './ReactRepositorySetupForm.reference'

const meta = { title: 'Ports/RepositorySetupForm', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const draft: RepositoryDraft = {
	path: null,
	remoteUrl: 'git@github.com:acme/web.git',
	remotes: [],
	defaultBranch: 'main',
	default: true,
	copyGlobsText: '.env.local\n.env.development',
	setupCommand: 'bun install',
	autoPushBranch: true,
}

const withRemotes: RepositoryDraft = {
	...draft,
	path: '/Users/dev/code/web',
	remotes: [
		{ name: 'origin', url: 'git@github.com:acme/web.git' },
		{ name: 'upstream', url: 'git@github.com:upstream/web.git' },
	],
}

// The dialog the app hosts the form in (RepositorySetupDialog).
const Frame = ({ children }: { children: ReactNode }) => (
	<Dialog open>
		<DialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
			<DialogHeader className="shrink-0 border-b p-6 pr-12">
				<DialogTitle>Repository setup</DialogTitle>
				<DialogDescription className="break-all">acme/web · Shared project recipe</DialogDescription>
			</DialogHeader>
			{children}
		</DialogContent>
	</Dialog>
)

interface FormState {
	initial: RepositoryDraft
	disabled?: boolean
	adding?: boolean
	withBack?: boolean
}

const common = {
	onSave: async () => {},
	onCancel: () => {},
	onBusyChange: () => {},
	hotkeyScope: HOTKEY_SCOPES.PROJECT_EDIT_DIALOG,
}

const reactForm = ({ withBack, ...state }: FormState) => (
	<Frame>
		<ReactRepositorySetupForm {...common} {...state} onBack={withBack ? () => {} : undefined} />
	</Frame>
)

const portForm = ({ withBack, ...state }: FormState) => (
	<Frame>
		<RepositorySetupForm {...common} {...state} onBack={withBack ? () => {} : undefined} />
	</Frame>
)

const pair = (name: string, state: FormState): Record<string, Story> => ({
	[`React${name}`]: { render: () => reactForm(state) },
	[`Port${name}`]: { render: () => portForm(state) },
})

const stories = {
	...pair('Edit', { initial: draft }),
	...pair('Adding', { initial: withRemotes, adding: true, withBack: true }),
	...pair('Disabled', { initial: draft, disabled: true }),
}

export const ReactEdit = stories.ReactEdit!
export const PortEdit = stories.PortEdit!
export const ReactAdding = stories.ReactAdding!
export const PortAdding = stories.PortAdding!
export const ReactDisabled = stories.ReactDisabled!
export const PortDisabled = stories.PortDisabled!
