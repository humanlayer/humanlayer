import { Tabs } from '@humanlayer/ui/components/tabs'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createCollection, localOnlyCollectionOptions } from '@tanstack/db'
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ReactNode } from 'react'

import { SyncContext } from '@/components/providers/SyncContext'

import { WiredGitHubTab } from '../WiredGitHubTab'
import { TAB_SCOPE, type TabState, WiredGitHubTabDemo } from './wired-github-tab.pair.ui'

// The API is not reachable in Storybook, so both tabs draw what they hold before an answer: the panel and nothing in it.
const meta = { title: 'Ports/WiredGitHubTab', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

// The tab asks which host the session runs on: empty collections answer that it has none.
// SAFETY: a story: only the two collections are read, and only through live queries.
const SYNC = {
	sessionsCollection: createCollection(
		localOnlyCollectionOptions<{ id: string }>({ getKey: (row) => row.id, gcTime: 0 }),
	),
	onlineHostsCollection: createCollection(
		localOnlyCollectionOptions<{ host_id: string }>({ getKey: (row) => row.host_id, gcTime: 0 }),
	),
} as never

const Frame = ({ children }: { children: ReactNode }) => (
	<div className="flex h-[240px] w-[352px] flex-col border border-border/60 bg-background">{children}</div>
)

const withReact = (state: TabState): Story => ({
	render: () => (
		<SyncContext.Provider value={SYNC}>
			<Frame>
				<Tabs value={state === 'active' ? 'github' : 'other'} className="min-h-0 flex-1 gap-0">
					<WiredGitHubTab scope={TAB_SCOPE} workspaceRevision="rev-1" />
				</Tabs>
			</Frame>
		</SyncContext.Provider>
	),
})

const withPort = (state: TabState): Story => ({
	render: () => (
		<Frame>
			<Island component={WiredGitHubTabDemo} props={{ state }} />
		</Frame>
	),
})

export const ReactActive = withReact('active')
export const PortActive = withPort('active')
export const ReactInactive = withReact('inactive')
export const PortInactive = withPort('inactive')
