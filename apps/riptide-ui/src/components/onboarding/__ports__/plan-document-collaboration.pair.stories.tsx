import { Button } from '@humanlayer/ui/components/button'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { useState } from 'react'

import { ApiBridge, AuthBridge, SyncBridge } from '@/effect-ui/bridge-keys'
import { type RecentPlanDocument, RecentPlanDocumentsState } from '@/hooks/live-queries/useRecentPlanDocuments'
import { useRiptideApi } from '@/orpc/client'

import { PlanDocumentCollaborationStep } from '../PlanDocumentCollaborationStep.ui'
import { RecentPlanDocumentRow } from '../RecentPlanDocumentRow'

const meta = {
	title: 'Ports/PlanDocumentCollaborationStep',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="w-[640px] bg-accent/5 px-5 py-4 text-sm leading-6 text-muted-foreground">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}
const USER_ID = 'user-1'
const ORGANIZATION_ID = 'org-1'

const document: RecentPlanDocument = {
	id: 'artifact-1',
	taskId: 'task-1',
	fileName: '2026-11-20-design-prd.md',
	documentType: 'design-prd',
	taskName: 'Add cost metrics',
	resourceOwnerUserId: USER_ID,
	shareEnabled: false,
	shareKey: null,
}

// What the React step drew for each state of the recent plan documents.
function ReactStep({ state }: { state: RecentPlanDocumentsState }) {
	const userId = USER_ID
	return (
		<div className="space-y-4">
			<p>
				<strong className="font-medium text-foreground">
					Invite a teammate to comment while the direction is still easy to improve.
				</strong>{' '}
				Choose one of your recent plan documents to share.
			</p>
			<div className="grid gap-2 sm:grid-cols-2">
				<div className="border p-3">
					<div className="text-xs font-semibold uppercase tracking-wide text-accent">
						Cloud link · collaborate
					</div>
					<p className="mt-1 text-xs leading-5">
						Teammates sign in, request access if needed, and can comment.
					</p>
				</div>
				<div className="border p-3">
					<div className="text-xs font-semibold uppercase tracking-wide text-[var(--terminal-warning)]">
						Public link · view only
					</div>
					<p className="mt-1 text-xs leading-5">
						Anyone with the link can read, but public viewers cannot comment.
					</p>
				</div>
			</div>
			{RecentPlanDocumentsState.$match(state, {
				Disabled: () => null,
				Loading: () => <p role="status">Loading recent plan documents…</p>,
				Error: ({ retry }) => (
					<div className="flex items-center justify-between gap-3 border border-destructive/50 p-3">
						<span>Could not load recent plan documents.</span>
						<Button size="sm" variant="outline" onClick={retry}>
							Retry
						</Button>
					</div>
				),
				Ready: ({ documents }) =>
					documents.length === 0 || !userId ? (
						<div className="space-y-3 border-t pt-3">
							<p>Start an RPI workflow to create a plan document you can share for feedback.</p>
							<Button onClick={noop}>Create an RPI workflow task</Button>
						</div>
					) : (
						<div>
							<div className="text-[11px] font-semibold uppercase tracking-[0.13em] text-accent">
								Recent plan documents
							</div>
							{documents.map((candidate) => (
								<RecentPlanDocumentRow key={candidate.id} document={candidate} userId={userId} />
							))}
						</div>
					),
			})}
		</div>
	)
}

const artifactRow = {
	id: document.id,
	task_id: document.taskId,
	file_name: document.fileName,
	frontmatter: { type: 'design-prd' },
	last_updated_at: BigInt(1),
	resource_owner_user_id: USER_ID,
	share_enabled: false,
	share_key: null,
	organization_id: ORGANIZATION_ID,
	created_by: USER_ID,
	is_deleted: false,
}

const collectionOf = <Row extends { readonly id: string }>(rows: readonly Row[]) =>
	createCollection<Row, string>({
		id: `plan-documents-${crypto.randomUUID()}`,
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

function PortStep({ documents, expanded }: { documents: boolean; expanded: boolean }) {
	const [sync] = useState(() => ({
		artifactsMetadataCollection: collectionOf(documents ? [artifactRow] : []),
		tasksCollection: collectionOf([{ id: document.taskId, name: document.taskName }]),
	}))
	// The preview's publisher stages the real contexts again whenever they change: this renders after it, for the same change, and stages the story's.
	useRiptideApi()
	useAuth()
	// SAFETY: a story: the port reads only the organization id of the auth.
	stageBridge(AuthBridge, { organizationId: ORGANIZATION_ID, user: { id: USER_ID } } as never)
	// SAFETY: a story: the port reads only the user info query of the API.
	stageBridge(ApiBridge, {
		queryClient: {
			auth: {
				user: {
					info: {
						queryOptions: () => ({
							queryKey: ['story-user-info'],
							queryFn: async () => ({
								organizationId: ORGANIZATION_ID,
								userId: USER_ID,
								commitTrackingEnabled: false,
								prTrackingEnabled: false,
							}),
						}),
					},
				},
			},
		},
	} as never)
	// SAFETY: a story: the port reads only the artifact and task collections of the sync context.
	stageBridge(SyncBridge, sync as never)
	return (
		<Island
			component={PlanDocumentCollaborationStep}
			props={{ expanded }}
			onEmit={noop}
			islandKey={`story-plan-step-${documents}-${expanded}`}
		/>
	)
}

export const ReactNoDocuments: Story = {
	render: () => <ReactStep state={RecentPlanDocumentsState.Ready({ documents: [] })} />,
}
export const PortNoDocuments: Story = { render: () => <PortStep documents={false} expanded /> }
export const ReactWithDocument: Story = {
	render: () => <ReactStep state={RecentPlanDocumentsState.Ready({ documents: [document] })} />,
}
export const PortWithDocument: Story = { render: () => <PortStep documents expanded /> }
export const ReactCollapsed: Story = { render: () => <ReactStep state={RecentPlanDocumentsState.Disabled()} /> }
export const PortCollapsed: Story = { render: () => <PortStep documents={false} expanded={false} /> }
