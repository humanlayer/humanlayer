import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'
import { useForm } from 'react-hook-form'

import type { NewTaskFormV2Input } from '@/components/NewTaskFormV2'
import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { type SubmitState, useNewTaskFormStore } from '@/hooks/stores/newTaskFormStore'

import { FormActionsSection } from '../FormActionsSection'
import { FormActionsSection as PortFormActionsSection } from '../FormActionsSection.ui'

const meta = { title: 'Ports/FormActionsSection', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = async () => {}

// Every collection the section reads is empty: no host is online, so the warning shows and the submit button stays disabled.
const emptyCollection = () =>
	createCollection<{ id: string }, string>({
		id: `form-actions-${crypto.randomUUID()}`,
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

interface Variant {
	readonly submitState: SubmitState
	readonly launchModalOpen: boolean
	readonly creationBlockedReason: string | null
}

const IDLE: SubmitState = { isSubmitting: false, operations: [], createdTaskId: null }

function useStaged({ submitState, launchModalOpen }: Variant) {
	const [staged] = useState(() => {
		const collection = emptyCollection()
		return {
			sync: { onlineHostsCollection: collection, sessionsCollection: collection },
			internal: { confirmTx: { providerLoginRequests: noop } },
		}
	})
	const form = useForm<NewTaskFormV2Input>({
		// SAFETY: the section reads only the directory and the workspace timing of the form.
		defaultValues: { directory: '/Users/demo/code/syncopate', workspaceTiming: 'later' } as NewTaskFormV2Input,
	})
	useNewTaskFormStore.setState({ form, submitState, launchModalOpen })
	return staged
}

function ReactFrame({ variant, children }: { variant: Variant; children: ReactNode }) {
	const { sync, internal } = useStaged(variant)
	return (
		// SAFETY: a story: the section reads only the empty collections staged above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>
				<div className="w-[720px]">{children}</div>
			</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

function PortFrame({ variant, children }: { variant: Variant; children: ReactNode }) {
	const { sync, internal } = useStaged(variant)
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the port reads only the empty collections staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return <div className="w-[720px]">{children}</div>
}

const reactSection = (variant: Variant) => (
	<FormActionsSection
		displayName="Fix the login redirect"
		creationBlockedReason={variant.creationBlockedReason}
		onSubmit={() => undefined}
		onCancel={() => undefined}
		onCreateTaskRetry={() => undefined}
		onOperationRetry={() => undefined}
		onWorkspaceOperationRetry={() => undefined}
		onOperationSkip={() => undefined}
		onOperationProceedAnyway={() => undefined}
		onOperationRemoveAll={() => undefined}
		onReset={() => undefined}
		onSkipToTask={() => undefined}
	/>
)

const portSection = (variant: Variant) => (
	<Island
		component={PortFormActionsSection}
		props={{ displayName: 'Fix the login redirect', creationBlockedReason: variant.creationBlockedReason }}
	/>
)

const IDLE_VARIANT: Variant = { submitState: IDLE, launchModalOpen: false, creationBlockedReason: null }
const BLOCKED: Variant = {
	submitState: IDLE,
	launchModalOpen: false,
	creationBlockedReason: 'Connect a GitHub repository to create a task from an issue.',
}
const SUBMITTING: Variant = {
	submitState: {
		isSubmitting: true,
		createdTaskId: 'task-1',
		operations: [
			{ id: 'ws-setup-1', name: 'Create worktree for api', status: 'success', scope: 'workspace' },
			{ id: 'create-task', name: 'Create task', status: 'success', scope: 'task' },
			{ id: 'session-1', name: 'Launch research session', status: 'running', scope: 'session' },
			{ id: 'session-2', name: 'Launch design session', status: 'pending', scope: 'session' },
		],
	},
	launchModalOpen: false,
	creationBlockedReason: null,
}
const FAILED: Variant = {
	submitState: {
		isSubmitting: false,
		createdTaskId: null,
		operations: [
			{
				id: 'ws-setup-1',
				name: 'Create worktree for api',
				status: 'error',
				errorMessage: 'Could not run the setup script.',
				command: 'git worktree add ../api-fix',
				scope: 'workspace',
			},
			{
				id: 'ws-clone-2',
				name: 'Clone web',
				status: 'error',
				errorMessage: 'The repository was not found.',
				scope: 'workspace',
			},
			{
				id: 'create-task',
				name: 'Create task',
				status: 'error',
				errorMessage: 'The server did not respond.',
				scope: 'task',
			},
			{
				id: 'session-1',
				name: 'Launch research session',
				status: 'error',
				errorMessage: 'The host went offline.',
				resolutionHint: { text: 'Start the daemon and', url: 'https://example.com/docs', anchorText: 'read the docs.' },
				scope: 'session',
			},
			{ id: 'session-2', name: 'Launch design session', status: 'skipped', scope: 'session' },
		],
	},
	launchModalOpen: false,
	creationBlockedReason: null,
}
const MODAL: Variant = { submitState: IDLE, launchModalOpen: true, creationBlockedReason: null }

export const ReactIdle: Story = {
	render: () => <ReactFrame variant={IDLE_VARIANT}>{reactSection(IDLE_VARIANT)}</ReactFrame>,
}
export const PortIdle: Story = {
	render: () => <PortFrame variant={IDLE_VARIANT}>{portSection(IDLE_VARIANT)}</PortFrame>,
}

export const ReactBlocked: Story = {
	render: () => <ReactFrame variant={BLOCKED}>{reactSection(BLOCKED)}</ReactFrame>,
}
export const PortBlocked: Story = {
	render: () => <PortFrame variant={BLOCKED}>{portSection(BLOCKED)}</PortFrame>,
}

export const ReactSubmitting: Story = {
	render: () => <ReactFrame variant={SUBMITTING}>{reactSection(SUBMITTING)}</ReactFrame>,
}
export const PortSubmitting: Story = {
	render: () => <PortFrame variant={SUBMITTING}>{portSection(SUBMITTING)}</PortFrame>,
}

export const ReactFailed: Story = {
	render: () => <ReactFrame variant={FAILED}>{reactSection(FAILED)}</ReactFrame>,
}
export const PortFailed: Story = {
	render: () => <PortFrame variant={FAILED}>{portSection(FAILED)}</PortFrame>,
}

export const ReactLaunchModal: Story = {
	render: () => <ReactFrame variant={MODAL}>{reactSection(MODAL)}</ReactFrame>,
}
export const PortLaunchModal: Story = {
	render: () => <PortFrame variant={MODAL}>{portSection(MODAL)}</PortFrame>,
}
