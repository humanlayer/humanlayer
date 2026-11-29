import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'
import { useForm } from 'react-hook-form'

import type { NewTaskFormV2Input } from '@/components/NewTaskFormV2'
import { SyncContext } from '@/components/providers/SyncContext'
import { SyncBridge } from '@/effect-ui/bridge-keys'
import { useNewTaskFormStore } from '@/hooks/stores/newTaskFormStore'
import { workspaceConfigQueryKey } from '@/hooks/use-workspace-config-state'
import { type WorkspaceConfigLoadState } from '@/lib/workspace-config'
import type { EffectiveRepoEntry } from '@/lib/workspace-config-schema'

import type { WorkspaceTiming } from '../shared'
import { WorkspaceSetupSection } from '../WorkspaceSetupSection'
import { WorkspaceSetupSection as PortWorkspaceSetupSection } from '../WorkspaceSetupSection.ui'

const meta = { title: 'Ports/WorkspaceSetupSection', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

// Every collection the section reads is empty: no host is online, so the local machine is the host.
const emptyCollection = () =>
	createCollection<{ id: string }, string>({
		id: `workspace-setup-${crypto.randomUUID()}`,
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

const repo = (localPath: string, extra: Partial<EffectiveRepoEntry> = {}): EffectiveRepoEntry => ({
	localPath,
	sourceRef: 'origin/main',
	setupCommand: 'bun install',
	copyGlobs: [],
	primary: false,
	...extra,
})

const configOf = (repos: EffectiveRepoEntry[]): WorkspaceConfigLoadState => ({
	status: 'ready',
	isInsideGitRepository: true,
	config: {
		disabled: false,
		setupBlocksFirstSession: false,
		disabledSource: 'default',
		pathTemplate: '~/.humanlayer/workspaces/{{ TASKSLUG }}/{{ REPOBASENAME }}',
		branchTemplate: '{{ TASKSLUG }}',
		sourceRef: 'origin/main',
		setupCommand: '',
		copyGlobs: [],
		repos,
		isMissingConfig: false,
	},
})

interface Variant {
	readonly directory: string
	readonly workspaceTiming: WorkspaceTiming
	readonly loadState: WorkspaceConfigLoadState
}

const NEVER: Variant = { directory: '/demo/never', workspaceTiming: 'never', loadState: { status: 'missing' } }
const MISSING: Variant = { directory: '/demo/missing', workspaceTiming: 'now', loadState: { status: 'missing' } }
const BROKEN: Variant = {
	directory: '/demo/broken',
	workspaceTiming: 'now',
	loadState: { status: 'error', file: 'workspace.json', message: 'Unexpected token } in JSON at position 41' },
}
const NOT_GIT: Variant = {
	directory: '/demo/not-git',
	workspaceTiming: 'now',
	loadState: { status: 'missing', isInsideGitRepository: false },
}
const SINGLE: Variant = {
	directory: '/demo/single',
	workspaceTiming: 'now',
	loadState: configOf([repo('.', { primary: true })]),
}
const MULTI: Variant = {
	directory: '/demo/multi',
	workspaceTiming: 'now',
	loadState: configOf([
		repo('api', { description: 'The HTTP API', primary: true }),
		repo('web', { description: 'The web client', setupCommand: '' }),
		repo('docs', { sourceRef: 'origin/docs' }),
	]),
}
const MANY: Variant = {
	directory: '/demo/many',
	workspaceTiming: 'now',
	loadState: configOf(
		['api', 'web', 'docs', 'infra', 'sdk', 'cli', 'billing'].map((name) =>
			repo(name, { description: `The ${name} package` }),
		),
	),
}

// The form the parent builds, and the load state the section's query would have read from the desktop app.
function useStaged({ directory, workspaceTiming, loadState }: Variant) {
	const queryClient = useQueryClient()
	const [staged] = useState(() => {
		// The section reads the desktop app's files through the electron or tauri bridge, which a story has not.
		Object.assign(window, { __RIPTIDE_ELECTRON__: true })
		queryClient.setQueryData(workspaceConfigQueryKey(directory), loadState)
		const collection = emptyCollection()
		return { sync: { onlineHostsCollection: collection, sessionsCollection: collection } }
	})
	const form = useForm<NewTaskFormV2Input>({
		// SAFETY: the section reads only these fields of the form.
		defaultValues: { workflow: 'rpi', workspaceTiming, directory, slug: 'fix-login' } as NewTaskFormV2Input,
	})
	useNewTaskFormStore.setState({ form })
	return staged
}

function ReactFrame({ variant, children }: { variant: Variant; children: ReactNode }) {
	const { sync } = useStaged(variant)
	return (
		// SAFETY: a story: the section reads only the empty collections staged above.
		<SyncContext.Provider value={sync as never}>
			<div className="w-[720px]">{children}</div>
		</SyncContext.Provider>
	)
}

function PortFrame({ variant, children }: { variant: Variant; children: ReactNode }) {
	const { sync } = useStaged(variant)
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the port reads only the empty collections staged above.
	stageBridge(SyncBridge, sync as never)
	return <div className="w-[720px]">{children}</div>
}

const reactSection = (
	<WorkspaceSetupSection onConfigureWorkspaceWithAgent={() => undefined} persistAxisPreferences={() => undefined} />
)
const portSection = <Island component={PortWorkspaceSetupSection} props={{}} onEmit={() => undefined} />

export const ReactNever: Story = {
	render: () => <ReactFrame variant={NEVER}>{reactSection}</ReactFrame>,
}
export const PortNever: Story = {
	render: () => <PortFrame variant={NEVER}>{portSection}</PortFrame>,
}

export const ReactMissing: Story = {
	render: () => <ReactFrame variant={MISSING}>{reactSection}</ReactFrame>,
}
export const PortMissing: Story = {
	render: () => <PortFrame variant={MISSING}>{portSection}</PortFrame>,
}

export const ReactBroken: Story = {
	render: () => <ReactFrame variant={BROKEN}>{reactSection}</ReactFrame>,
}
export const PortBroken: Story = {
	render: () => <PortFrame variant={BROKEN}>{portSection}</PortFrame>,
}

export const ReactNotGit: Story = {
	render: () => <ReactFrame variant={NOT_GIT}>{reactSection}</ReactFrame>,
}
export const PortNotGit: Story = {
	render: () => <PortFrame variant={NOT_GIT}>{portSection}</PortFrame>,
}

export const ReactSingle: Story = {
	render: () => <ReactFrame variant={SINGLE}>{reactSection}</ReactFrame>,
}
export const PortSingle: Story = {
	render: () => <PortFrame variant={SINGLE}>{portSection}</PortFrame>,
}

export const ReactMulti: Story = {
	render: () => <ReactFrame variant={MULTI}>{reactSection}</ReactFrame>,
}
export const PortMulti: Story = {
	render: () => <PortFrame variant={MULTI}>{portSection}</PortFrame>,
}

export const ReactMany: Story = {
	render: () => <ReactFrame variant={MANY}>{reactSection}</ReactFrame>,
}
export const PortMany: Story = {
	render: () => <PortFrame variant={MANY}>{portSection}</PortFrame>,
}
