import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useAuth } from '@workos-inc/authkit-react'
import { useState } from 'react'

import { ApiBridge } from '@/effect-ui/bridge-keys'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { useRiptideApi } from '@/orpc/client'

import { ProjectCreatePage } from '../ProjectCreatePage'
import { ProjectCreator } from '../ProjectCreator'

const meta = {
	title: 'Ports/ProjectCreatePage',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="w-[640px] pb-96">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}
const create = async () => {}

function useEnabled(enabled: boolean) {
	useState(() => {
		useSettingsStore.setState({ projectsV2Enabled: enabled })
		return enabled
	})
}

// The page as the React original drew it, while the GitHub connections load: its creator wiring passed these flags.
function ReactPage({ enabled }: { enabled: boolean }) {
	useEnabled(enabled)
	if (!enabled) {
		return <p className="text-sm text-muted-foreground">Enable Projects V2 in Experiments to create projects.</p>
	}
	return (
		<div className="space-y-4">
			<p className="text-sm leading-relaxed text-muted-foreground">
				A project groups repositories and their setup instructions. Each task starts in its own workspace,
				created from this project.
			</p>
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
	)
}

function PortPage({ enabled }: { enabled: boolean }) {
	useEnabled(enabled)
	// The preview's publisher stages the real API again whenever it changes: this renders after it, for the same change, and stages the story's.
	useRiptideApi()
	useAuth()
	// SAFETY: a story: the page reads only the connections query of the API, which never answers.
	stageBridge(ApiBridge, {
		queryClient: {
			integrations: {
				github: {
					listConnections: {
						queryOptions: () => ({
							queryKey: ['story-project-create-page-connections'],
							queryFn: () => new Promise<never>(() => {}),
						}),
					},
				},
			},
		},
	} as never)
	return <ProjectCreatePage />
}

export const ReactEnabled: Story = { render: () => <ReactPage enabled /> }
export const PortEnabled: Story = { render: () => <PortPage enabled /> }

export const ReactDisabled: Story = { render: () => <ReactPage enabled={false} /> }
export const PortDisabled: Story = { render: () => <PortPage enabled={false} /> }
