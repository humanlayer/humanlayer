import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { useState } from 'react'

import { AuthBridge, SyncBridge } from '@/effect-ui/bridge-keys'
import { createLauncherV3DraftPersistence, type LauncherV3Storage } from '@/modules/launcher-v3/launcher-v3-drafts'
import { createLauncherV3DefaultValues } from '@/modules/launcher-v3/launcher-v3-form'
import { formatTimestamp } from '@/utils/formatting'

import { LauncherRecentDrafts } from '../drafts/LauncherRecentDrafts'
import { LauncherRecentDraftsWired } from '../drafts/LauncherRecentDraftsWired.ui'
import { createLauncherV3DraftController } from '../drafts/useLauncherV3DraftController.ui'

const meta = {
	title: 'Ports/LauncherWiredDrafts',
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

const noop = () => {}
const USER_ID = 'user-1'
const UPDATED_AT = 1_700_000_000_000
const DAY = 86_400_000

const draftRows = [
	{ id: 'draft-1', name: 'Fix the flaky login test', ticket_description: null, updated_at: BigInt(UPDATED_AT) },
	{ id: 'draft-2', name: 'Untitled Draft', ticket_description: 'Add retries to the sync client', updated_at: BigInt(UPDATED_AT - DAY) },
].map((row) => ({
	slug: null,
	default_working_directory: null,
	ticket_id: null,
	ticket_provider: null,
	created_at: null,
	is_draft: true,
	archived: false,
	resource_owner_user_id: USER_ID,
	...row,
}))

const reactDrafts = [
	{ id: 'draft-1', text: 'Fix the flaky login test', timeLabel: formatTimestamp(new Date(UPDATED_AT)) },
	{ id: 'draft-2', text: 'Add retries to the sync client', timeLabel: formatTimestamp(new Date(UPDATED_AT - DAY)) },
]

function memoryStorage(): LauncherV3Storage {
	const items = new Map<string, string>()
	return {
		get length() {
			return items.size
		},
		key: (index) => [...items.keys()][index] ?? null,
		getItem: (key) => items.get(key) ?? null,
		setItem: (key, value) => {
			items.set(key, value)
		},
		removeItem: (key) => {
			items.delete(key)
		},
	}
}

function draftsCollection() {
	return createCollection<(typeof draftRows)[number], string>({
		id: `launcher-drafts-${crypto.randomUUID()}`,
		getKey: (row) => row.id,
		startSync: true,
		sync: {
			sync: ({ begin, write, commit, markReady }) => {
				begin()
				for (const row of draftRows) {
					write({ type: 'insert', value: row })
				}
				commit()
				markReady()
			},
		},
	})
}

function PortDrafts({ disabled }: { disabled: boolean }) {
	const [collection] = useState(() => draftsCollection())
	const [values] = useState(() => createLauncherV3DefaultValues())
	const [controller] = useState(() =>
		createLauncherV3DraftController({
			persistence: createLauncherV3DraftPersistence(memoryStorage(), { userId: USER_ID, organizationId: 'org-1' }),
		}),
	)
	// The preview's publisher stages the real auth again whenever it changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the port reads only the user's id of the auth.
	stageBridge(AuthBridge, { user: { id: USER_ID } } as never)
	// SAFETY: a story: the port reads only the tasks collection of the sync context.
	stageBridge(SyncBridge, { tasksCollection: collection } as never)
	return (
		<Island
			component={LauncherRecentDraftsWired}
			props={{ values, baseline: values, disabled, draftController: controller }}
		/>
	)
}

export const ReactList: Story = {
	render: () => (
		<LauncherRecentDrafts drafts={reactDrafts} visible onRestore={noop} onArchive={noop} onViewAll={noop} />
	),
}
export const PortList: Story = { render: () => <PortDrafts disabled={false} /> }
// A disabled form hides the list: the React wrapper passes `visible={false}`.
export const ReactDisabled: Story = {
	render: () => (
		<LauncherRecentDrafts drafts={reactDrafts} visible={false} onRestore={noop} onArchive={noop} onViewAll={noop} />
	),
}
export const PortDisabled: Story = { render: () => <PortDrafts disabled /> }
