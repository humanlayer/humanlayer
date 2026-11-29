import { Checkbox } from '@humanlayer/ui/components/checkbox'
import { Field, FieldDescription, FieldLabel } from '@humanlayer/ui/components/field'
import { Input } from '@humanlayer/ui/components/input'
import { Label } from '@humanlayer/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@humanlayer/ui/components/select'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { Monitor } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { useForm } from 'react-hook-form'

import { getOnlineHostKey } from '@/collections/online-host-key'
import type { NewTaskFormV2Input } from '@/components/NewTaskFormV2'
import { SyncContext } from '@/components/providers/SyncContext'
import { AuthBridge, SyncBridge } from '@/effect-ui/bridge-keys'
import { useNewTaskFormStore } from '@/hooks/stores/newTaskFormStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

import { HostDirectorySection } from '../HostDirectorySection'
import { HostDirectorySection as HostDirectorySectionPort } from '../HostDirectorySection.ui'

const meta = {
	title: 'Ports/HostDirectorySection',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="w-[640px]">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}
const USER_ID = 'user-1'

interface Variant {
	readonly directory: string
	readonly defaultDirectory: string
	readonly setAsDefault: boolean
	readonly isSubmitting: boolean
}

const EMPTY: Variant = { directory: '', defaultDirectory: '~/', setAsDefault: false, isSubmitting: false }
const TYPED: Variant = { directory: '/Users/dev/code/web', defaultDirectory: '~/', setAsDefault: true, isSubmitting: false }
const SUBMITTING: Variant = { ...TYPED, isSubmitting: true }

const collectionOf = <Row extends { readonly id: string }>(rows: readonly Row[]) =>
	createCollection<Row, string>({
		id: `host-directory-${crypto.randomUUID()}`,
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

const hostRows = [
	{
		id: 'host-1',
		host_id: 'host-1',
		organization_id: 'org-1',
		user_id: USER_ID,
		host_name: 'work-laptop',
		status: 'online',
		last_seen: BigInt(Date.now()),
		capabilities: null,
	},
	{
		id: 'host-2',
		host_id: 'host-2',
		organization_id: 'org-1',
		user_id: USER_ID,
		host_name: 'build-box',
		status: 'online',
		last_seen: BigInt(Date.now()),
		capabilities: null,
	},
]

// The form the parent registers in the store, and the settings and submit state the section reads.
function useStaged(variant: Variant, withHosts: boolean) {
	const [sync] = useState(() => ({
		onlineHostsCollection: collectionOf(withHosts ? hostRows : []),
		sessionsCollection: collectionOf<{ id: string }>([]),
	}))
	const form = useForm<NewTaskFormV2Input>({
		// SAFETY: the section reads only these fields of the form.
		defaultValues: { directory: variant.directory, codingAgent: 'claude', provider: 'anthropic' } as NewTaskFormV2Input,
	})
	useSettingsStore.setState({ defaultDirectory: variant.defaultDirectory })
	useNewTaskFormStore.setState({
		form,
		submitState: { isSubmitting: variant.isSubmitting, operations: [], createdTaskId: null },
	})
	return sync
}

function ReactFrame({ variant, children }: { variant: Variant; children: ReactNode }) {
	const sync = useStaged(variant, false)
	// SAFETY: a story: the section reads only the collections staged above.
	return <SyncContext.Provider value={sync as never}>{children}</SyncContext.Provider>
}

function PortFrame({ variant, withHosts, children }: { variant: Variant; withHosts: boolean; children: ReactNode }) {
	const sync = useStaged(variant, withHosts)
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	if (withHosts) {
		// SAFETY: a story: the port reads only the user's id of the auth.
		stageBridge(AuthBridge, { user: { id: USER_ID } } as never)
	}
	// SAFETY: a story: the port reads only the collections staged above.
	stageBridge(SyncBridge, sync as never)
	return <>{children}</>
}

// A parent with a gap: the port draws a `contents` box where React drew a fragment.
const Column = ({ children }: { children: ReactNode }) => <div className="flex flex-col gap-6">{children}</div>

function PortSection({ variant, withHosts = false }: { variant: Variant; withHosts?: boolean }) {
	const [setAsDefault, setSetAsDefault] = useState(variant.setAsDefault)
	return (
		<PortFrame variant={variant} withHosts={withHosts}>
			<Column>
				<Island
					component={HostDirectorySectionPort}
					props={{ setAsDefault }}
					onEmit={(event) => {
						if (event._tag === 'ToggledSetAsDefault') setSetAsDefault(event.checked)
					}}
					islandKey="story-host-directory"
				/>
			</Column>
		</PortFrame>
	)
}

function ReactSection({ variant }: { variant: Variant }) {
	const [setAsDefault, setSetAsDefault] = useState(variant.setAsDefault)
	return (
		<ReactFrame variant={variant}>
			<Column>
				<HostDirectorySection
					onHostChange={noop}
					onDirectoryBlur={noop}
					setAsDefault={setAsDefault}
					onSetAsDefaultChange={setSetAsDefault}
				/>
			</Column>
		</ReactFrame>
	)
}

// What the React section draws for two online hosts: its hooks need the signed-in user, which the preview has not got.
function ReactTwoHosts({ variant }: { variant: Variant }) {
	const hosts = [...hostRows].sort((left, right) => left.host_name.localeCompare(right.host_name))
	const hostId = hosts[0]?.host_id ?? ''
	const showSetAsDefaultCheckbox = variant.directory !== '' && variant.directory !== variant.defaultDirectory
	return (
		<Column>
			<div className="space-y-1">
				<label
					htmlFor="host-picker-select"
					className="text-xs uppercase tracking-wider text-muted-foreground flex items-center gap-1"
				>
					<Monitor className="h-3 w-3" /> Host
				</label>
				<Select value={hostId} onValueChange={noop}>
					<SelectTrigger id="host-picker-select" className="w-full">
						<SelectValue placeholder="Select a host..." />
					</SelectTrigger>
					<SelectContent>
						{hosts.map((host) => (
							<SelectItem key={getOnlineHostKey(host)} value={host.host_id}>
								{`${host.host_name} (${host.host_id.substring(0, 6)})`}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>
			<Field>
				<FieldLabel>Directory</FieldLabel>
				<div>
					<Input
						placeholder="Working directory..."
						value={variant.directory}
						onChange={noop}
						className="font-mono"
					/>
				</div>
				<FieldDescription>The repository or directory you want to work out of for this task</FieldDescription>
				{showSetAsDefaultCheckbox && (
					<div className="flex items-center gap-2 mt-1">
						<Checkbox id="v2-set-as-default-dir" checked={variant.setAsDefault} onCheckedChange={noop} />
						<Label htmlFor="v2-set-as-default-dir" className="text-sm text-muted-foreground cursor-pointer">
							Set as default working directory for new tasks
						</Label>
					</div>
				)}
			</Field>
		</Column>
	)
}

export const ReactEmpty: Story = { render: () => <ReactSection variant={EMPTY} /> }
export const PortEmpty: Story = { render: () => <PortSection variant={EMPTY} /> }
export const ReactTyped: Story = { render: () => <ReactSection variant={TYPED} /> }
export const PortTyped: Story = { render: () => <PortSection variant={TYPED} /> }
export const ReactSubmitting: Story = { render: () => <ReactSection variant={SUBMITTING} /> }
export const PortSubmitting: Story = { render: () => <PortSection variant={SUBMITTING} /> }
export const ReactHostsTyped: Story = { render: () => <ReactTwoHosts variant={TYPED} /> }
export const PortHostsTyped: Story = { render: () => <PortSection variant={TYPED} withHosts /> }
