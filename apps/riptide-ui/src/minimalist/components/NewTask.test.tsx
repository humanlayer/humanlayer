import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useSettingsStore } from '@/hooks/stores/settingsStore'

import { NewTask } from './NewTask'

const {
	useHosts,
	useProjects,
	useTask,
	useRecentDirectories,
	useSlashCommands,
	useTaskWorkspaceSetup,
	launchInTask,
	startTask,
	navigate,
} = vi.hoisted(() => ({
	startTask: vi.fn(),
	useHosts: vi.fn(),
	useProjects: vi.fn(),
	useTask: vi.fn(),
	useRecentDirectories: vi.fn(),
	useSlashCommands: vi.fn(),
	useTaskWorkspaceSetup: vi.fn(),
	launchInTask: vi.fn(),
	navigate: vi.fn(),
}))

function hostView(id: string, online = true) {
	return { host: { host_id: id, supported_models: null }, name: id, online }
}

vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({}) }))
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }))
vi.mock('@/orpc/client', () => ({
	useRiptideApi: () => ({
		client: {},
		queryClient: {
			projectWorkspaces: { getStatus: { queryOptions: () => ({}) } },
			projects: { v2: { repositorySources: { get: { queryOptions: () => ({}) } } } },
		},
	}),
}))
vi.mock('@/minimalist/lib/launch', async (importOriginal) => ({
	...(await importOriginal<typeof import('@/minimalist/lib/launch')>()),
	launchInTask,
	startTask,
}))
vi.mock('@/minimalist/lib/data', () => ({
	useProjects,
	useTask,
	useRecentDirectories,
	useHosts,
	useTaskTree: () => ({ recent: [] }),
	useTaskWorkspaceBaseDirectory: () => null,
	useSlashCommands,
}))
vi.mock('@/hooks/live-queries/useTaskWorkspaceSetup', () => ({ useTaskWorkspaceSetup }))
vi.mock('@/minimalist/lib/ui-state', () => ({ useUi: () => ({ showToast: vi.fn() }) }))
vi.mock('@/minimalist/lib/use-attachments', () => ({ useAttachments: () => ({ metadata: [], blocked: false }) }))
vi.mock('@/minimalist/components/Composer', () => ({
	Composer: ({
		value,
		onChange,
		children,
		onSubmit,
		submitDisabled,
		submitLabel,
		placeholder,
	}: {
		value: string
		onChange: (value: string) => void
		children: ReactNode
		onSubmit: () => void
		submitDisabled: boolean
		submitLabel: string
		placeholder: string
	}) => (
		<div>
			{children}
			<textarea
				aria-label="Task instructions"
				placeholder={placeholder}
				value={value}
				onChange={(event) => onChange(event.target.value)}
			/>
			<button type="button" disabled={submitDisabled} onClick={onSubmit}>
				{submitLabel}
			</button>
		</div>
	),
}))
// The directory menu is the real one, so a session in a moved directory task picks from it.
vi.mock('@/minimalist/components/LaunchMenus', async (importOriginal) => ({
	...(await importOriginal<typeof import('@/minimalist/components/LaunchMenus')>()),
	HostIcon: () => null,
	HostMenu: ({ onPick }: { onPick: (hostId: string) => void }) => (
		<>
			<button type="button" onClick={() => onPick('host')}>
				Pick host
			</button>
			<button type="button" onClick={() => onPick('mac')}>
				Pick mac
			</button>
			<button type="button" onClick={() => onPick('vm')}>
				Pick vm
			</button>
		</>
	),
	TargetMenu: ({
		open,
		onPick,
	}: {
		open: boolean
		onPick: (target: { kind: 'directory'; path: string }) => void
	}) => (
		<>
			{open ? <div>Project picker</div> : null}
			<button type="button" onClick={() => onPick({ kind: 'directory', path: '/Users/me/repos/self' })}>
				Pick directory
			</button>
		</>
	),
}))
vi.mock('@/minimalist/components/Menu', async (importOriginal) => ({
	...(await importOriginal<typeof import('@/minimalist/components/Menu')>()),
	Menu: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? <div>{children}</div> : null),
}))
vi.mock('@/minimalist/components/IssueDialog', () => ({ IssueDialog: () => null }))

beforeEach(() => {
	vi.clearAllMocks()
	localStorage.clear()
	launchInTask.mockResolvedValue(undefined)
	startTask.mockResolvedValue(undefined)
	useHosts.mockReturnValue({ hosts: [hostView('host')], isReady: true })
	useProjects.mockReturnValue({ data: [{ id: 'project', name: 'HumanLayer', repositories: [] }], isPending: false })
	useTask.mockReturnValue({ task: null, sessions: [], isReady: true })
	useRecentDirectories.mockReturnValue([])
	useSlashCommands.mockReturnValue([])
	useTaskWorkspaceSetup.mockReturnValue({ rowsByHost: new Map(), isReady: true })
})

function expectPlainLanding(container: HTMLElement, heading: string) {
	expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(heading)
	expect(container.querySelector('.hero')?.children).toHaveLength(1)
	expect(container.querySelector('.hero svg')).toBeNull()
	expect(container.querySelector('.cards')).toBeNull()
	expect(screen.getByRole('textbox', { name: 'Task instructions' })).toBeInTheDocument()
}

vi.mock('@/minimalist/components/WiredTaskNavigation', () => ({ WiredTaskNavigation: () => null }))

describe('minimalist launch landing', () => {
	it('shows only the greeting above the input for a new task and keeps the project picker', () => {
		const { container } = render(<NewTask projectId="project" />)
		expectPlainLanding(container, 'What should we work on in HumanLayer?')
		fireEvent.click(within(screen.getByRole('heading')).getByRole('button', { name: 'HumanLayer' }))
		expect(screen.getByText('Project picker')).toBeInTheDocument()
		fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Fix the model picker' } })
		expect(screen.getByRole('textbox')).toHaveValue('Fix the model picker')
	})

	it('names the task when starting a new session', () => {
		useTask.mockReturnValue({
			task: { id: 'task', name: 'Fix tab shortcuts', project_id: 'project', workspace_id: 'workspace' },
			sessions: [{ id: 'session', host_id: 'host', working_directory: '/code/checkout' }],
			isReady: true,
		})
		const { container } = render(<NewTask existingTaskId="task" />)
		expectPlainLanding(container, 'New session in Fix tab shortcuts')
		expect(useSlashCommands).toHaveBeenLastCalledWith({
			hostId: 'host',
			workspacePath: '/code/checkout',
			agent: 'claude',
		})
		expect(screen.queryByRole('button', { name: 'HumanLayer' })).not.toBeInTheDocument()
	})

	it('uses the directory name for a directory task', () => {
		const { container } = render(<NewTask directory="/code/my-app" />)
		expectPlainLanding(container, 'What should we work on in my-app?')
	})

	it('uses the session directory when the task has no project', () => {
		useTask.mockReturnValue({
			task: { id: 'task', name: 'Fix tab shortcuts', project_id: null, workspace_id: null },
			sessions: [{ id: 'session', host_id: 'host', working_directory: '/code/my-app' }],
			isReady: true,
		})
		const { container } = render(<NewTask existingTaskId="task" />)
		expectPlainLanding(container, 'New session in Fix tab shortcuts')
	})

	it('keeps a plain greeting when no project or directory is selected', () => {
		useProjects.mockReturnValue({ data: [], isPending: false })
		const { container } = render(<NewTask />)
		expectPlainLanding(container, 'What should we work on?')
	})
})

describe('minimalist launch autocomplete context', () => {
	it('does not discover the previous host directory when a project task moves to another host', () => {
		useTask.mockReturnValue({
			task: { id: 'task', name: 'Move the project', workspace_id: 'workspace', project_id: 'project' },
			sessions: [{ id: 'session', host_id: 'old-host', working_directory: '/old-host/workspace' }],
			isReady: true,
		})
		render(<NewTask existingTaskId="task" />)
		expect(useSlashCommands).toHaveBeenLastCalledWith({ hostId: 'host', workspacePath: null, agent: 'claude' })
	})

	it('discovers commands for the selected directory and coding agent', () => {
		const previous = useSettingsStore.getState()
		useSettingsStore.setState({ defaultAgent: 'codelayer', defaultCodelayerProvider: 'codex' })
		try {
			render(<NewTask directory="/code/my-app" />)
			expect(useSlashCommands).toHaveBeenLastCalledWith({
				hostId: 'host',
				workspacePath: '/code/my-app',
				agent: 'codelayer',
			})
		} finally {
			useSettingsStore.setState({
				defaultAgent: previous.defaultAgent,
				defaultCodelayerProvider: previous.defaultCodelayerProvider,
			})
		}
	})
})

describe('first session in an existing task', () => {
	it.each([
		{ workspace_id: 'workspace', default_working_directory: null },
		{ workspace_id: null, default_working_directory: '/code/existing' },
	])('launches without creating another task: %j', async (location) => {
		useTask.mockReturnValue({
			task: { id: 'task', name: 'Task with no sessions', project_id: null, slug: 'task', ...location },
			sessions: [],
			isReady: true,
		})
		render(<NewTask existingTaskId="task" />)
		fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Start working here' } })
		const start = screen.getByRole('button', { name: 'Start session' })
		expect(start).toBeEnabled()
		fireEvent.click(start)
		await waitFor(() => expect(launchInTask).toHaveBeenCalledOnce())
		expect(launchInTask.mock.calls[0]?.[1]).toMatchObject({ id: 'task' })
		expect(launchInTask.mock.calls[0]?.[2]).toMatchObject({
			hostId: 'host',
			text: 'Start working here',
			workingDirectory: location.default_working_directory ?? '',
		})
		expect(navigate).toHaveBeenCalledWith(
			expect.objectContaining({
				to: '/tasks/$taskId',
				params: { taskId: 'task' },
				search: { session: expect.any(String) },
			}),
		)
	})
})

describe('picking where a new task runs', () => {
	it('keeps a picked directory when the host is picked after it', async () => {
		// With a project to fall back on, losing the directory would launch a project worktree.
		render(<NewTask />)
		fireEvent.click(screen.getByRole('button', { name: 'Pick directory' }))
		fireEvent.click(screen.getByRole('button', { name: 'Pick host' }))
		expect(screen.getByText('In this directory')).toBeInTheDocument()
		fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Prep the weekly update' } })
		fireEvent.click(screen.getByRole('button', { name: 'Start task' }))
		await waitFor(() => expect(startTask).toHaveBeenCalledOnce())
		expect(startTask.mock.calls[0]?.[1]).toMatchObject({
			target: { kind: 'directory', path: '/Users/me/repos/self' },
		})
	})
})

describe('picking how big a new task is', () => {
	it('launches the workflow of the picked size and remembers the pick', async () => {
		const { unmount } = render(<NewTask />)
		fireEvent.click(screen.getByRole('button', { name: "Task size: Don't know yet" }))
		fireEvent.click(screen.getByRole('button', { name: /^Medium/ }))
		fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Add workflow picking' } })
		fireEvent.click(screen.getByRole('button', { name: 'Start task' }))
		await waitFor(() => expect(startTask).toHaveBeenCalledOnce())
		expect(startTask.mock.calls[0]?.[1]).toMatchObject({
			workflow: { workflowType: 'outline_only', autoAdvance: true },
		})
		unmount()
		render(<NewTask />)
		expect(screen.getByRole('button', { name: 'Task size: Medium' })).toBeInTheDocument()
	})

	it('launches a small task toward a pull request, with auto-advance that can be turned off', async () => {
		render(<NewTask />)
		fireEvent.click(screen.getByRole('button', { name: "Task size: Don't know yet" }))
		fireEvent.click(screen.getByRole('button', { name: /^Small/ }))
		fireEvent.click(screen.getByRole('button', { name: 'Task size: Small, auto-advance to pull request' }))
		fireEvent.click(screen.getByRole('button', { name: /^Auto-advance to pull request/ }))
		expect(screen.getByRole('button', { name: 'Task size: Small' })).toBeInTheDocument()
		fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Fix the typo' } })
		fireEvent.click(screen.getByRole('button', { name: 'Start task' }))
		await waitFor(() => expect(startTask).toHaveBeenCalledOnce())
		expect(startTask.mock.calls[0]?.[1]).toMatchObject({
			workflow: { workflowType: 'freeform', autoAdvance: false },
			directImplementation: true,
		})
	})
})

describe('a new session in a directory task', () => {
	const taskDirectory = '/Users/me/repos/self'

	beforeEach(() => {
		useHosts.mockReturnValue({ hosts: [hostView('mac'), hostView('vm')], isReady: true })
		useTask.mockReturnValue({
			task: {
				id: 'task',
				name: 'Prep the weekly update',
				project_id: null,
				workspace_id: null,
				slug: 'prep-the-weekly-update',
				default_working_directory: taskDirectory,
			},
			sessions: [{ id: 'session', host_id: 'mac', working_directory: taskDirectory }],
			isReady: true,
		})
	})

	function startSession() {
		fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Draft the summary' } })
		fireEvent.click(screen.getByRole('button', { name: 'Start session' }))
	}

	it("runs in the task's directory on its own host", async () => {
		render(<NewTask existingTaskId="task" />)
		expect(screen.queryByText('In this directory')).not.toBeInTheDocument()
		// On its own host the directory is a label, not a menu.
		expect(screen.queryByRole('button', { name: 'self' })).not.toBeInTheDocument()
		startSession()
		await waitFor(() => expect(launchInTask).toHaveBeenCalledOnce())
		expect(launchInTask.mock.calls[0]?.[2]).toMatchObject({ hostId: 'mac', workingDirectory: taskDirectory })
	})

	it("moves to a host that has used the task's directory and runs there", async () => {
		useRecentDirectories.mockImplementation((hostId: string | null) =>
			hostId === 'vm' ? ['/home/me/notes', taskDirectory] : [],
		)
		render(<NewTask existingTaskId="task" />)
		fireEvent.click(screen.getByRole('button', { name: 'Pick vm' }))
		expect(screen.getByText('In this directory')).toBeInTheDocument()
		expect(useSlashCommands).toHaveBeenLastCalledWith({
			hostId: 'vm',
			workspacePath: taskDirectory,
			agent: 'claude',
		})
		startSession()
		await waitFor(() => expect(launchInTask).toHaveBeenCalledOnce())
		expect(launchInTask.mock.calls[0]?.[2]).toMatchObject({ hostId: 'vm', workingDirectory: taskDirectory })
	})

	it("moves off an offline task host to one that has used the task's directory", async () => {
		useHosts.mockReturnValue({ hosts: [hostView('mac', false), hostView('vm')], isReady: true })
		useRecentDirectories.mockImplementation((hostId: string | null) => (hostId === 'vm' ? [taskDirectory] : []))
		render(<NewTask existingTaskId="task" />)
		startSession()
		await waitFor(() => expect(launchInTask).toHaveBeenCalledOnce())
		expect(launchInTask.mock.calls[0]?.[2]).toMatchObject({ hostId: 'vm', workingDirectory: taskDirectory })
	})

	it("asks for a directory on a host that hasn't used the task's directory", () => {
		useRecentDirectories.mockImplementation((hostId: string | null) => (hostId === 'vm' ? ['/home/me/notes'] : []))
		render(<NewTask existingTaskId="task" />)
		fireEvent.click(screen.getByRole('button', { name: 'Pick vm' }))
		expect(screen.getByRole('textbox')).toHaveAttribute('placeholder', 'Choose a directory on vm')
		expect(useSlashCommands).toHaveBeenLastCalledWith({ hostId: 'vm', workspacePath: null, agent: 'claude' })
		startSession()
		expect(screen.getByRole('button', { name: 'Start session' })).toBeDisabled()
		expect(launchInTask).not.toHaveBeenCalled()
	})

	it('runs in a recent directory chosen on the new host', async () => {
		useRecentDirectories.mockImplementation((hostId: string | null) => (hostId === 'vm' ? ['/home/me/notes'] : []))
		render(<NewTask existingTaskId="task" />)
		fireEvent.click(screen.getByRole('button', { name: 'Pick vm' }))
		fireEvent.click(screen.getByRole('button', { name: 'Choose a directory' }))
		expect(screen.getByText('Directories on vm')).toBeInTheDocument()
		fireEvent.click(screen.getByRole('button', { name: /^notes/ }))
		expect(screen.queryByText('Directories on vm')).not.toBeInTheDocument()
		expect(screen.getByRole('button', { name: 'notes' })).toBeInTheDocument()
		expect(screen.getByRole('textbox')).toHaveAttribute('placeholder', 'Ask the agent to do anything')
		expect(useSlashCommands).toHaveBeenLastCalledWith({
			hostId: 'vm',
			workspacePath: '/home/me/notes',
			agent: 'claude',
		})
		startSession()
		await waitFor(() => expect(launchInTask).toHaveBeenCalledOnce())
		expect(launchInTask.mock.calls[0]?.[2]).toMatchObject({ hostId: 'vm', workingDirectory: '/home/me/notes' })
	})

	it('runs in a path typed for the new host', async () => {
		render(<NewTask existingTaskId="task" />)
		fireEvent.click(screen.getByRole('button', { name: 'Pick vm' }))
		fireEvent.click(screen.getByRole('button', { name: 'Choose a directory' }))
		const path = screen.getByRole('textbox', { name: 'Directory path' })
		expect(path).toHaveAttribute('placeholder', 'Path on vm, e.g. ~/code/app')
		fireEvent.change(path, { target: { value: ' /srv/weekly ' } })
		fireEvent.click(screen.getByRole('button', { name: 'Use directory' }))
		expect(screen.getByRole('button', { name: 'weekly' })).toBeInTheDocument()
		startSession()
		await waitFor(() => expect(launchInTask).toHaveBeenCalledOnce())
		expect(launchInTask.mock.calls[0]?.[2]).toMatchObject({ hostId: 'vm', workingDirectory: '/srv/weekly' })
	})

	it("goes back to the task's directory on its own host and drops the chosen one", async () => {
		useRecentDirectories.mockImplementation((hostId: string | null) => (hostId === 'vm' ? ['/home/me/notes'] : []))
		render(<NewTask existingTaskId="task" />)
		fireEvent.click(screen.getByRole('button', { name: 'Pick vm' }))
		fireEvent.click(screen.getByRole('button', { name: 'Choose a directory' }))
		fireEvent.click(screen.getByRole('button', { name: /^notes/ }))
		fireEvent.click(screen.getByRole('button', { name: 'Pick mac' }))
		expect(screen.queryByRole('button', { name: 'notes' })).not.toBeInTheDocument()
		// Back on the other host, the directory has to be chosen again.
		fireEvent.click(screen.getByRole('button', { name: 'Pick vm' }))
		expect(screen.getByRole('textbox')).toHaveAttribute('placeholder', 'Choose a directory on vm')
		fireEvent.click(screen.getByRole('button', { name: 'Pick mac' }))
		startSession()
		await waitFor(() => expect(launchInTask).toHaveBeenCalledOnce())
		expect(launchInTask.mock.calls[0]?.[2]).toMatchObject({ hostId: 'mac', workingDirectory: taskDirectory })
	})
})

describe('a new session in a task a teammate set up on their host', () => {
	const workspaceDirectory = '~/.humanlayer/workspaces/fix-login-45e1/monorepo'
	const nestedSpec = {
		directory: '/old/checkouts/services/api',
		workspaceBaseDirectory: '/old/workspace',
		repos: [
			{ localPath: '.', targetPath: '/old/workspace/services/api', primary: true },
			{ localPath: '../../clients/web', targetPath: '/old/workspace/clients/web', primary: false },
		],
	}

	beforeEach(() => {
		useHosts.mockReturnValue({ hosts: [hostView('mac')], isReady: true })
		useTask.mockReturnValue({
			task: {
				id: 'task',
				name: 'Fix the login bug',
				project_id: null,
				workspace_id: null,
				slug: 'fix-login',
				default_working_directory: workspaceDirectory,
				worktree_timing: 'now',
				workspace_spec: {
					directory: '~/code/monorepo',
					workspaceBaseDirectory: '~/.humanlayer/workspaces/fix-login-45e1',
					repos: [{ localPath: '.', targetPath: workspaceDirectory, primary: true }],
				},
			},
			// The teammate's session ran on their own host, which isn't one of yours.
			sessions: [{ id: 'session', host_id: 'teammate-host', working_directory: workspaceDirectory }],
			isReady: true,
		})
	})

	function startSession() {
		fireEvent.change(screen.getByRole('textbox', { name: 'Task instructions' }), {
			target: { value: 'Keep going' },
		})
		fireEvent.click(screen.getByRole('button', { name: 'Start session' }))
	}

	it('asks where the repository is on your host before it starts', () => {
		render(<NewTask existingTaskId="task" />)
		expect(screen.getByText("This task isn't set up on mac yet")).toBeInTheDocument()
		expect(screen.getByRole('textbox', { name: 'Task instructions' })).toHaveAttribute(
			'placeholder',
			'Enter where the repository is on mac',
		)
		// The host sets up the task's worktree from the checkout, so there is no directory to choose.
		expect(screen.queryByRole('button', { name: 'Choose a directory' })).not.toBeInTheDocument()
		startSession()
		expect(screen.getByRole('button', { name: 'Start session' })).toBeDisabled()
		expect(launchInTask).not.toHaveBeenCalled()
	})

	it('starts on your host with the repository location you entered', async () => {
		render(<NewTask existingTaskId="task" />)
		fireEvent.change(screen.getByRole('textbox', { name: 'Repository directory' }), {
			target: { value: ' ~/src/monorepo/ ' },
		})
		startSession()
		await waitFor(() => expect(launchInTask).toHaveBeenCalledOnce())
		expect(launchInTask.mock.calls[0]?.[2]).toMatchObject({
			hostId: 'mac',
			workingDirectory: workspaceDirectory,
			repositoryDirectory: '~/src/monorepo',
		})
	})

	it('rejects a relative path', () => {
		render(<NewTask existingTaskId="task" />)
		fireEvent.change(screen.getByRole('textbox', { name: 'Repository directory' }), {
			target: { value: 'src/monorepo' },
		})
		expect(screen.getByText('Enter an absolute path or one that starts with ~/.')).toBeInTheDocument()
		expect(screen.getByRole('button', { name: 'Start session' })).toBeDisabled()
	})

	it('starts without asking once your host has set the task up', async () => {
		useTaskWorkspaceSetup.mockReturnValue({ rowsByHost: new Map([['mac', [{}]]]), isReady: true })
		render(<NewTask existingTaskId="task" />)
		expect(screen.queryByText("This task isn't set up on mac yet")).not.toBeInTheDocument()
		startSession()
		await waitFor(() => expect(launchInTask).toHaveBeenCalledOnce())
		expect(launchInTask.mock.calls[0]?.[2]).toMatchObject({ hostId: 'mac', repositoryDirectory: null })
	})

	it('waits for the workspace setup to load before deciding', () => {
		useTaskWorkspaceSetup.mockReturnValue({ rowsByHost: new Map(), isReady: false })
		const { rerender } = render(<NewTask existingTaskId="task" />)
		expect(screen.getByRole('textbox', { name: 'Task instructions' })).toHaveAttribute(
			'placeholder',
			'Loading workspace…',
		)
		expect(screen.queryByRole('textbox', { name: 'Repository directory' })).not.toBeInTheDocument()
		startSession()
		expect(launchInTask).not.toHaveBeenCalled()
		useTaskWorkspaceSetup.mockReturnValue({ rowsByHost: new Map(), isReady: true })
		rerender(<NewTask existingTaskId="task" />)
		expect(screen.getByRole('textbox', { name: 'Repository directory' })).toBeInTheDocument()
	})

	it('uses the newly selected host’s primary worktree, not the last session’s directory', async () => {
		useHosts.mockReturnValue({ hosts: [hostView('teammate-host'), hostView('vm')], isReady: true })
		useTaskWorkspaceSetup.mockReturnValue({
			isReady: true,
			rowsByHost: new Map([
				[
					'vm',
					[
						{
							host_id: 'vm',
							resolved_workspace_spec: {
								directory: '/vm/checkouts/monorepo',
								workspaceBaseDirectory: '/vm/workspace',
								repos: [{ localPath: '.', primary: true, targetPath: '/vm/workspace/monorepo' }],
							},
						},
					],
				],
			]),
		})
		render(<NewTask existingTaskId="task" />)
		fireEvent.click(screen.getByRole('button', { name: 'Pick vm' }))
		startSession()
		await waitFor(() => expect(launchInTask).toHaveBeenCalledOnce())
		expect(launchInTask.mock.calls[0]?.[2]).toMatchObject({
			hostId: 'vm',
			workingDirectory: '/vm/workspace/monorepo',
			repositoryDirectory: null,
		})
	})

	it.each([
		[null, '/old/workspace/clients/web'],
		['/old/workspace/clients/web/tests', '/old/workspace/clients/web/tests'],
	])('launches with the selected non-primary or custom directory %s', async (customPath, workingDirectory) => {
		const current = useTask.getMockImplementation()?.()
		useTask.mockReturnValue({ ...current, task: { ...current.task, workspace_spec: nestedSpec } })
		useTaskWorkspaceSetup.mockReturnValue({
			isReady: true,
			rowsByHost: new Map([['mac', [{ host_id: 'mac' }]]]),
		})
		render(<NewTask existingTaskId="task" />)
		fireEvent.click(screen.getByRole('button', { name: 'api' }))
		expect(screen.getByRole('button', { name: /workspace root/i })).toBeInTheDocument()
		expect(screen.getByRole('textbox', { name: 'Directory path' })).toBeInTheDocument()
		if (customPath) {
			fireEvent.change(screen.getByRole('textbox', { name: 'Directory path' }), { target: { value: customPath } })
			fireEvent.click(screen.getByRole('button', { name: 'Use directory' }))
		} else {
			fireEvent.click(screen.getByRole('button', { name: /clients\/web/ }))
		}
		startSession()
		await waitFor(() => expect(launchInTask).toHaveBeenCalledOnce())
		expect(launchInTask.mock.calls[0]?.[2]).toMatchObject({
			hostId: 'mac',
			workingDirectory,
			repositoryDirectory: null,
		})
	})

	it('keeps the offline reason instead of asking for a checkout', () => {
		useHosts.mockReturnValue({ hosts: [hostView('teammate-host', false)], isReady: true })
		render(<NewTask existingTaskId="task" />)
		expect(screen.getByRole('textbox', { name: 'Task instructions' })).toHaveAttribute(
			'placeholder',
			'teammate-host is offline',
		)
		expect(screen.queryByRole('textbox', { name: 'Repository directory' })).not.toBeInTheDocument()
	})

	it('shows and previews nested checkout paths, but submits their containing directory', async () => {
		const current = useTask.getMockImplementation()?.()
		useTask.mockReturnValue({ ...current, task: { ...current.task, workspace_spec: nestedSpec } })
		render(<NewTask existingTaskId="task" />)
		expect(screen.getByText(/services\/api.*clients\/web/)).toBeInTheDocument()
		fireEvent.change(screen.getByRole('textbox', { name: 'Directory containing repositories' }), {
			target: { value: '/my/checkouts/' },
		})
		expect(screen.getByText('/my/checkouts/services/api')).toBeInTheDocument()
		expect(screen.getByText('/my/checkouts/clients/web')).toBeInTheDocument()
		startSession()
		await waitFor(() => expect(launchInTask).toHaveBeenCalledOnce())
		expect(launchInTask.mock.calls[0]?.[2]).toMatchObject({
			hostId: 'mac',
			workingDirectory: '/old/workspace/services/api',
			repositoryDirectory: '/my/checkouts',
		})
	})
})
