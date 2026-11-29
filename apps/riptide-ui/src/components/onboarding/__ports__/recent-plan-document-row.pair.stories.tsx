import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ReactNode } from 'react'

import { SyncContext } from '@/components/providers/SyncContext'
import type { RecentPlanDocument } from '@/hooks/live-queries/useRecentPlanDocuments'

import { RecentPlanDocumentRow } from '../RecentPlanDocumentRow'
import { ReactRecentPlanDocumentRow } from './ReactRecentPlanDocumentRow.reference'

const meta = {
	title: 'Ports/RecentPlanDocumentRow',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="w-[560px] max-w-full p-4">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

// The React row asks `useSync()` for the context when it renders; only a click reads a collection from it.
// SAFETY: a story: nothing reads the context's collections before a click.
const ReactSync = ({ children }: { children: ReactNode }) => <SyncContext.Provider value={{} as never}>{children}</SyncContext.Provider>

const document = (overrides: Partial<RecentPlanDocument>): RecentPlanDocument => ({
	id: 'artifact-1',
	taskId: 'task-1',
	fileName: '2026-01-02_user-onboarding-flow.md',
	documentType: 'design-prd',
	taskName: 'Improve onboarding',
	resourceOwnerUserId: 'user-1',
	shareEnabled: false,
	shareKey: null,
	...overrides,
})

const WITH_TASK = document({})
const NO_TASK = document({ id: 'artifact-2', fileName: '07-structure_outline.md', documentType: 'structure-outline', taskName: undefined })

export const ReactWithTask: Story = {
	render: () => (
		<ReactSync>
			<ReactRecentPlanDocumentRow document={WITH_TASK} userId="user-1" />
		</ReactSync>
	),
}
export const PortWithTask: Story = {
	render: () => <RecentPlanDocumentRow document={WITH_TASK} userId="user-1" />,
}

export const ReactWithoutTask: Story = {
	render: () => (
		<ReactSync>
			<ReactRecentPlanDocumentRow document={NO_TASK} userId="user-1" />
		</ReactSync>
	),
}
export const PortWithoutTask: Story = {
	render: () => <RecentPlanDocumentRow document={NO_TASK} userId="user-1" />,
}
