import type { WorkspaceHostGroup } from '@/lib/workspace-host-groups'

export const workspaceHosts: WorkspaceHostGroup[] = [
	{
		hostId: 'a1b2c3d4-host-one',
		hostName: 'dev-laptop',
		userId: null,
		setupRow: null,
		configured: true,
		isCurrentUserHost: false,
		workspaceView: {
			source: 'workspace_spec',
			workspaceBaseDirectory: '/Users/dev/workspaces/task-1',
			setupBlocksFirstSession: false,
			repos: [
				{
					localPath: '/Users/dev/code/app',
					relativePath: 'app',
					targetPath: '/Users/dev/workspaces/task-1/app',
					materialized: true,
					description: 'The main application',
					sourceRef: 'main',
					branch: 'task-1',
					primary: true,
				},
				{
					localPath: '/Users/dev/code/docs',
					relativePath: 'docs',
					targetPath: '/Users/dev/workspaces/task-1/docs',
					materialized: false,
					sourceRef: 'main',
					branch: 'task-1',
					primary: false,
				},
			],
		},
	},
	{
		hostId: 'e5f6a7b8-host-two',
		hostName: null,
		userId: null,
		setupRow: null,
		configured: false,
		isCurrentUserHost: false,
		workspaceView: {
			source: 'workspace_spec',
			workspaceBaseDirectory: '/home/build/workspaces/task-1',
			setupBlocksFirstSession: false,
			repos: [
				{
					localPath: '/home/build/code/app',
					relativePath: 'app',
					targetPath: '/home/build/workspaces/task-1/app',
					materialized: false,
					sourceRef: 'main',
					branch: 'task-1',
					primary: true,
				},
			],
		},
	},
]
