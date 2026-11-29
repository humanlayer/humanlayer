import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@humanlayer/ui/components/dialog'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useAuth } from '@workos-inc/authkit-react'

import { ProjectCreator } from '@/components/projects/ProjectCreator'
import { ApiBridge } from '@/effect-ui/bridge-keys'
import { useRiptideApi } from '@/orpc/client'

import { CreateProjectDialog } from '../CreateProjectDialog.ui'

const meta = {
	title: 'Ports/LauncherWiredCreateProject',
	parameters: { layout: 'fullscreen' },
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}
const create = async () => {}

// What the dialog draws while the GitHub connections load: the React wiring passed the creator the same flags.
function ReactCreateProjectDialog() {
	return (
		<Dialog open>
			<DialogContent className="flex h-[85vh] max-h-[85vh] flex-col overflow-hidden sm:max-w-5xl">
				<div data-testid="create-project-scroll-area" className="min-h-0 flex-1 space-y-4 overflow-y-auto">
					<DialogHeader>
						<DialogTitle>Create new project</DialogTitle>
						<DialogDescription>
							A project is a reusable recipe for repositories and their setup instructions. It creates a
							workspace for each task that uses it.
						</DialogDescription>
					</DialogHeader>
					<ProjectCreator
						onCreate={create}
						onCancel={noop}
						pending={false}
						onSubmittingChange={noop}
						githubRepositories={[]}
						githubRepositoriesLoading
						githubConnected={false}
					/>
				</div>
			</DialogContent>
		</Dialog>
	)
}

function PortCreateProjectDialog() {
	// The preview's publisher stages the real API again whenever it changes: this renders after it, for the same change, and stages the story's.
	useRiptideApi()
	useAuth()
	// SAFETY: a story: the port reads only the connections query of the API, which never answers.
	stageBridge(ApiBridge, {
		queryClient: {
			integrations: {
				github: {
					listConnections: {
						queryOptions: () => ({
							queryKey: ['story-github-connections'],
							queryFn: () => new Promise<never>(() => {}),
						}),
					},
				},
			},
		},
	} as never)
	return <Island component={CreateProjectDialog} props={{ open: true }} onEmit={noop} islandKey="story-create-project" />
}

export const ReactOpen: Story = { render: () => <ReactCreateProjectDialog /> }
export const PortOpen: Story = { render: () => <PortCreateProjectDialog /> }
