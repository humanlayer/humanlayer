import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ReactNode } from 'react'

import { SyncContext } from '@/components/providers/SyncContext'
import type { NotificationRow } from '@/lib/notifications/notification-row'

import { WiredNotificationList } from '../WiredNotificationList'
import { WiredNotificationList as WiredNotificationListPort } from '../WiredNotificationList.ui'

const meta = {
	title: 'Ports/WiredNotificationList',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="w-[30rem] bg-muted shadow-xl">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

// The React list asks `useSync()` for the context when it renders; only opening a row reads a collection from it.
// SAFETY: a story: nothing reads the context's collections before a row is opened.
const ReactSync = ({ children }: { children: ReactNode }) => <SyncContext.Provider value={{} as never}>{children}</SyncContext.Provider>

const MINUTE = 60_000
const AT = Date.UTC(2026, 0, 2, 12, 0, 0)

const ROWS: NotificationRow[] = [
	{
		key: 'approval:session-1',
		kind: 'approval',
		at: AT - MINUTE,
		actors: [{ agent: true }],
		count: 1,
		subject: 'Refactor the billing hooks',
		taskName: 'Billing cleanup',
		detail: null,
		destination: { kind: 'session', sessionId: 'session-1' },
		dismissible: false,
	},
	{
		key: 'ready:session-2',
		kind: 'ready_for_input',
		at: AT - 5 * MINUTE,
		actors: [{ agent: true }],
		count: 1,
		subject: 'Fix the flaky sync test',
		taskName: null,
		detail: null,
		destination: { kind: 'session', sessionId: 'session-2' },
		dismissible: true,
	},
	{
		key: 'invite:session-3',
		kind: 'prompt_invite',
		at: AT - 40 * MINUTE,
		actors: [{ guestName: 'Ada' }],
		count: 1,
		subject: 'Write the migration plan',
		taskName: 'Plan',
		detail: 'Multiplayer Prompting',
		destination: { kind: 'session', sessionId: 'session-3' },
		dismissible: true,
	},
]

export const ReactRows: Story = { render: () => (
		<ReactSync>
			<WiredNotificationList rows={ROWS} />
		</ReactSync>
	), }
export const PortRows: Story = { render: () => <Island component={WiredNotificationListPort} props={{ rows: ROWS }} /> }

export const ReactEmpty: Story = { render: () => (
		<ReactSync>
			<WiredNotificationList rows={[]} />
		</ReactSync>
	), }
export const PortEmpty: Story = { render: () => <Island component={WiredNotificationListPort} props={{ rows: [] }} /> }
