import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { GitHubIssuePreview, type GitHubIssuePreviewData } from '../GitHubIssuePreview'
import { GitHubIssuePreview as GitHubIssuePreviewUi } from '../GitHubIssuePreview.ui'

const meta = {
	title: 'Ports/GitHubIssuePreview',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="w-[min(38rem,calc(100vw-2rem))]">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const preview: GitHubIssuePreviewData = {
	repository: { fullName: 'acme/web-platform' },
	issueNumber: 482,
	title: 'Preserve repository identity when importing issue URLs',
	url: 'https://github.com/acme/web-platform/issues/482',
	state: 'open',
	body: 'Pasting a complete GitHub issue URL should **select the installed repository** and show an authoritative preview.\n\n- Preserve stable repository identity\n- Render issue Markdown',
	labels: ['integration', 'desktop'],
	assignees: ['octocat'],
	authorLogin: 'mona',
	createdAt: '2026-07-17T12:00:00Z',
	updatedAt: '2026-07-17T13:00:00Z',
	comments: [
		{
			id: '9001',
			url: 'https://github.com/acme/web-platform/issues/482#issuecomment-9001',
			body: 'Confirmed on desktop. The `repositoryId` remains stable.',
			authorLogin: 'octocat',
			createdAt: '2026-07-17T12:30:00Z',
			updatedAt: '2026-07-17T12:30:00Z',
		},
		{
			id: '9002',
			url: 'https://github.com/acme/web-platform/issues/482#issuecomment-9002',
			body: '',
			authorLogin: null,
			createdAt: '2026-07-17T13:00:00Z',
			updatedAt: '2026-07-17T13:00:00Z',
		},
	],
}

const bare: GitHubIssuePreviewData = {
	...preview,
	state: 'closed',
	body: '',
	labels: [],
	assignees: [],
	authorLogin: null,
	comments: [],
}

const expand = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
	for (let attempt = 0; attempt < 100; attempt += 1) {
		const button = canvasElement.querySelector('button[aria-label="Show issue details"]')
		if (button instanceof HTMLButtonElement) {
			button.click()
			return
		}
		await new Promise((resolve) => setTimeout(resolve, 50))
	}
}

const react = (data: GitHubIssuePreviewData): Story => ({ render: () => <GitHubIssuePreview preview={data} /> })
const port = (data: GitHubIssuePreviewData): Story => ({
	render: () => <Island component={GitHubIssuePreviewUi} props={{ preview: data }} />,
})

export const ReactCollapsed = react(preview)
export const PortCollapsed = port(preview)

export const ReactExpanded: Story = { ...react(preview), play: expand }
export const PortExpanded: Story = { ...port(preview), play: expand }

export const ReactBareExpanded: Story = { ...react(bare), play: expand }
export const PortBareExpanded: Story = { ...port(bare), play: expand }
