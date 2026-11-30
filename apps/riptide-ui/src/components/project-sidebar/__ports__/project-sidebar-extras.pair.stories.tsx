import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { SidebarSession } from '@humanlayer/ui/components/sidebar/types'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useFocusStore } from '@/hooks/stores/focusStore'

import type { SidebarProject } from '../derive-project-sidebar'
import { ProjectSidebarExtras, ProjectSidebarReadNotice } from '../ProjectSidebarExtras'
import { ProjectSidebarExtrasDemo, ProjectSidebarReadNoticeDemo } from './project-sidebar-extras.pair.ui'

const meta = {
	title: 'Ports/ProjectSidebarExtras',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="w-[280px] border border-border/60 bg-background">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const session = (id: string, name: string, status: SidebarSession['status']): SidebarSession => ({
	id,
	name,
	ownerUserId: 'user-1',
	status,
	createdAt: '2h',
})

const project = (id: string, name: string, archived: boolean): SidebarProject =>
	// SAFETY: a story: the sections read only the id, the name and the archived flag.
	({ id, name, archived }) as never

const STANDALONE = [session('session-1', 'Wire up billing', 'running'), session('session-2', 'Plan the roadmap', undefined)]
const EMPTY_PROJECTS = [project('p-1', 'Docs', false), project('p-2', 'Legacy', true)]

function collectionOf() {
	return createCollection<{ id: string }, string>({
		id: `project-sidebar-extras-${crypto.randomUUID()}`,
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
}

function useStaged() {
	const [staged] = useState(() => {
		useFocusStore.setState({ focusedSidebarItem: null })
		return {
			sync: {
				sessionsCollection: collectionOf(),
				tasksCollection: collectionOf(),
				eventsCollection: collectionOf(),
				queuedMessagesCollection: collectionOf(),
			},
			internal: { confirmTx: {} },
		}
	})
	return staged
}

function ReactFrame({ children }: { children: ReactNode }) {
	const { sync, internal } = useStaged()
	return (
		// SAFETY: a story: the rows read only the collections staged above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>{children}</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

function PortFrame({ children }: { children: ReactNode }) {
	const { sync, internal } = useStaged()
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the rows read only the collections staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return children
}

interface Variant {
	readonly standaloneSessions: SidebarSession[]
	readonly emptyProjects: SidebarProject[]
	// Opens the empty projects section by clicking its button, as a user would.
	readonly openEmpty?: boolean
}

const openEmpty = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
	for (let attempt = 0; attempt < 100; attempt++) {
		const button = canvasElement.querySelector<HTMLButtonElement>('button[aria-controls]')
		if (button) {
			button.click()
			return
		}
		await new Promise((resolve) => setTimeout(resolve, 50))
	}
}

const react = (variant: Variant): Story => ({
	render: () => (
		<ReactFrame>
			<ProjectSidebarExtras standaloneSessions={variant.standaloneSessions} emptyProjects={variant.emptyProjects} />
		</ReactFrame>
	),
	play: variant.openEmpty ? openEmpty : undefined,
})
const port = (variant: Variant): Story => ({
	render: () => (
		<PortFrame>
			<Island
				component={ProjectSidebarExtrasDemo}
				props={{ standaloneSessions: variant.standaloneSessions, emptyProjects: variant.emptyProjects }}
				islandKey="project-sidebar-extras-story"
			/>
		</PortFrame>
	),
	play: variant.openEmpty ? openEmpty : undefined,
})

const noticeProps = { error: false, ready: true, projectsPending: false, workspaceError: false }
const notice = (props: typeof noticeProps) => ({
	react: { render: () => <ProjectSidebarReadNotice {...props} retry={noop} /> } satisfies Story,
	port: {
		render: () => (
			<Island component={ProjectSidebarReadNoticeDemo} props={props} islandKey="project-sidebar-notice-story" />
		),
	} satisfies Story,
})

const STANDALONE_ONLY: Variant = { standaloneSessions: STANDALONE, emptyProjects: [] }
const EMPTY_CLOSED: Variant = { standaloneSessions: [], emptyProjects: EMPTY_PROJECTS }
const EMPTY_OPEN: Variant = { standaloneSessions: [], emptyProjects: EMPTY_PROJECTS, openEmpty: true }
const BOTH: Variant = { standaloneSessions: STANDALONE, emptyProjects: EMPTY_PROJECTS }
const NOTHING: Variant = { standaloneSessions: [], emptyProjects: [] }

export const ReactStandalone = react(STANDALONE_ONLY)
export const PortStandalone = port(STANDALONE_ONLY)
export const ReactEmptyClosed = react(EMPTY_CLOSED)
export const PortEmptyClosed = port(EMPTY_CLOSED)
export const ReactEmptyOpen = react(EMPTY_OPEN)
export const PortEmptyOpen = port(EMPTY_OPEN)
export const ReactBoth = react(BOTH)
export const PortBoth = port(BOTH)
export const ReactNothing = react(NOTHING)
export const PortNothing = port(NOTHING)

const ERROR = notice({ ...noticeProps, error: true })
const WORKSPACE_ERROR = notice({ ...noticeProps, workspaceError: true })
const LOADING = notice({ ...noticeProps, ready: false })
const PROJECTS_PENDING = notice({ ...noticeProps, projectsPending: true })
const SETTLED = notice(noticeProps)

export const ReactNoticeError = ERROR.react
export const PortNoticeError = ERROR.port
export const ReactNoticeWorkspaceError = WORKSPACE_ERROR.react
export const PortNoticeWorkspaceError = WORKSPACE_ERROR.port
export const ReactNoticeLoading = LOADING.react
export const PortNoticeLoading = LOADING.port
export const ReactNoticeProjectsPending = PROJECTS_PENDING.react
export const PortNoticeProjectsPending = PROJECTS_PENDING.port
export const ReactNoticeSettled = SETTLED.react
export const PortNoticeSettled = SETTLED.port
