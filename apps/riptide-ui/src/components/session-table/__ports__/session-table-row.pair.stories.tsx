import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Table, TableBody, TableHead, TableHeader, TableRow } from '@humanlayer/ui/components/table'
import type { Meta, StoryObj } from '@storybook/react'
import type { ReactNode } from 'react'
import { fn } from 'storybook/test'

import type { OrgMember } from '@/hooks/useOrgMembers'

import { SessionTableRow } from '../SessionTableRow'
import { getSessionStatusClass, getSessionStatusDisplay, type TableSession } from '../types'
import { SessionTableRowPairDemo } from './session-table-row.pair.ui'

const base: TableSession = {
	id: '1',
	title: 'Implement authentication flow',
	status: 'running',
	workingDirectory: '/Users/dev/projects/myapp/src/features/auth',
	lastActivityAt: '2024-01-01T00:00:00.000Z',
	taskId: 'task-1',
	taskName: 'Authentication rework',
	labels: [
		{ name: 'bug', title: 'Bug' },
		{ name: 'feature', title: 'Feature' },
	],
}

const members = new Map<string, OrgMember>([
	['user-1', { id: 'user-1', email: 'ada@example.com', firstName: 'Ada', lastName: 'Lovelace' }],
])

interface RowState {
	session: TableSession
	isFocused: boolean
	isDraftsView: boolean
	hideTaskColumn: boolean
	showCreatedBy: boolean
	compactMode: boolean
	orgMembers: Map<string, OrgMember> | undefined
	hideActionMenu: boolean
	isShareLinkHidden: boolean
	isArchiveActionHidden: boolean
	isBypassActionHidden: boolean
	isEditing: boolean
	editValue: string
}

const state = (overrides: Partial<RowState> = {}): RowState => ({
	session: base,
	isFocused: false,
	isDraftsView: false,
	hideTaskColumn: false,
	showCreatedBy: false,
	compactMode: false,
	orgMembers: undefined,
	hideActionMenu: false,
	isShareLinkHidden: false,
	isArchiveActionHidden: false,
	isBypassActionHidden: false,
	isEditing: false,
	editValue: '',
	...overrides,
})

const meta = { title: 'Ports/SessionTableRow', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const ReactTable = ({ children }: { children: ReactNode }) => (
	<Table>
		<TableHeader>
			<TableRow>
				<TableHead className="pl-16">Status</TableHead>
				<TableHead>Title</TableHead>
				<TableHead>Labels</TableHead>
				<TableHead>Task</TableHead>
				<TableHead>Working Directory</TableHead>
				<TableHead>Updated</TableHead>
				<TableHead className="w-[40px]" />
			</TableRow>
		</TableHeader>
		<TableBody>{children}</TableBody>
	</Table>
)

const reactRow = (s: RowState) => (
	<ReactTable>
		<SessionTableRow
			{...s}
			onEditChange={fn()}
			onEditSave={fn()}
			onEditCancel={fn()}
			onStartEdit={fn()}
			onRowClick={fn()}
			onRowMouseEnter={fn()}
			onRowMouseLeave={fn()}
			onOpenArchiveDialog={fn()}
			onOpenBypassDialog={fn()}
			renderSessionStatus={(session) => (
				<span className={getSessionStatusClass(session.status)}>{getSessionStatusDisplay(session.status)}</span>
			)}
		/>
	</ReactTable>
)

const portRow = (s: RowState) => <Island component={SessionTableRowPairDemo} props={s} />

const pair = (name: string, s: RowState): Record<string, Story> => ({
	[`React${name}`]: { render: () => reactRow(s) },
	[`Port${name}`]: { render: () => portRow(s) },
})

const stories = {
	...pair('Default', state()),
	...pair('Focused', state({ isFocused: true })),
	...pair('Unread', state({ session: { ...base, isUnread: true } })),
	...pair('Editing', state({ isEditing: true, editValue: 'Implement authentication flow' })),
	...pair('Draft', state({ session: { ...base, status: 'draft' } })),
	...pair('DraftsView', state({ isDraftsView: true, session: { ...base, status: 'draft' } })),
	...pair('Archived', state({ session: { ...base, archived: true } })),
	...pair('Failed', state({ session: { ...base, status: 'failed', dangerouslySkipPermissions: true } })),
	...pair('Lost', state({ session: { ...base, status: 'lost' } })),
	...pair('Launching', state({ session: { ...base, status: 'launching' } })),
	...pair('InterruptRequested', state({ session: { ...base, status: 'interrupt_requested' } })),
	...pair('SkipPermissions', state({ session: { ...base, dangerouslySkipPermissions: true } })),
	...pair('AutoAcceptEdits', state({ session: { ...base, autoAcceptEdits: true } })),
	...pair('Compact', state({ compactMode: true, hideTaskColumn: true })),
	...pair('NoTitleNoTask', state({ session: { ...base, title: undefined, taskName: undefined, labels: [] } })),
	...pair('CreatedByMember', state({ showCreatedBy: true, orgMembers: members, session: { ...base, createdByUserId: 'user-1' } })),
	...pair('CreatedByUnknown', state({ showCreatedBy: true, orgMembers: members, session: { ...base, createdByUserId: 'user-12345678' } })),
	...pair('NoMenu', state({ hideActionMenu: true })),
	...pair('MenuHiddenActions', state({ isShareLinkHidden: true, isBypassActionHidden: true })),
}

export const ReactDefault = stories.ReactDefault!
export const PortDefault = stories.PortDefault!
export const ReactFocused = stories.ReactFocused!
export const PortFocused = stories.PortFocused!
export const ReactUnread = stories.ReactUnread!
export const PortUnread = stories.PortUnread!
export const ReactEditing = stories.ReactEditing!
export const PortEditing = stories.PortEditing!
export const ReactDraft = stories.ReactDraft!
export const PortDraft = stories.PortDraft!
export const ReactDraftsView = stories.ReactDraftsView!
export const PortDraftsView = stories.PortDraftsView!
export const ReactArchived = stories.ReactArchived!
export const PortArchived = stories.PortArchived!
export const ReactFailed = stories.ReactFailed!
export const PortFailed = stories.PortFailed!
export const ReactLost = stories.ReactLost!
export const PortLost = stories.PortLost!
export const ReactLaunching = stories.ReactLaunching!
export const PortLaunching = stories.PortLaunching!
export const ReactInterruptRequested = stories.ReactInterruptRequested!
export const PortInterruptRequested = stories.PortInterruptRequested!
export const ReactSkipPermissions = stories.ReactSkipPermissions!
export const PortSkipPermissions = stories.PortSkipPermissions!
export const ReactAutoAcceptEdits = stories.ReactAutoAcceptEdits!
export const PortAutoAcceptEdits = stories.PortAutoAcceptEdits!
export const ReactCompact = stories.ReactCompact!
export const PortCompact = stories.PortCompact!
export const ReactNoTitleNoTask = stories.ReactNoTitleNoTask!
export const PortNoTitleNoTask = stories.PortNoTitleNoTask!
export const ReactCreatedByMember = stories.ReactCreatedByMember!
export const PortCreatedByMember = stories.PortCreatedByMember!
export const ReactCreatedByUnknown = stories.ReactCreatedByUnknown!
export const PortCreatedByUnknown = stories.PortCreatedByUnknown!
export const ReactNoMenu = stories.ReactNoMenu!
export const PortNoMenu = stories.PortNoMenu!
export const ReactMenuHiddenActions = stories.ReactMenuHiddenActions!
export const PortMenuHiddenActions = stories.PortMenuHiddenActions!
