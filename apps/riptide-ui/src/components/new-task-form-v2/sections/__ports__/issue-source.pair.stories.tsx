import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { type ReactNode } from 'react'
import { useForm } from 'react-hook-form'

import type { NewTaskFormV2Input } from '@/components/NewTaskFormV2'
import { useNewTaskFormStore } from '@/hooks/stores/newTaskFormStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import type { TicketLookupError } from '@/lib/ticket-lookup-error'

import { IssueSourceSection } from '../IssueSourceSection'
import { IssueSourceSection as IssueSourceSectionPort } from '../IssueSourceSection.ui'

const meta = {
	title: 'Ports/IssueSourceSection',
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

const REPOSITORIES = [
	{
		connectionId: 'connection-1',
		repositoryId: 'repo-1',
		fullName: 'acme/web',
		accountLogin: 'acme',
		private: false,
		archived: false,
	},
	{
		connectionId: 'connection-1',
		repositoryId: 'repo-2',
		fullName: 'acme/internal-tools',
		accountLogin: 'acme',
		private: true,
		archived: false,
	},
]

const LOOKUP_ERROR: TicketLookupError = {
	type: 'lookup',
	message: 'No Linear ticket matches that id.',
	resolutionHint: {
		text: 'If it should exist, check the Linear connection in',
		url: 'https://example.com/settings',
		anchorText: 'organization settings',
	},
}

interface Variant {
	readonly issueSource: 'inline' | 'linear' | 'jira' | 'github'
	readonly ticketDescription?: string
	readonly ticketId?: string
	readonly formError?: string
	readonly linearEnabled?: boolean
	readonly jiraEnabled?: boolean
	readonly linearNeedsReauth?: boolean
	readonly isSubmitting?: boolean
	readonly isFetchingTicket?: boolean
	readonly isFetchingJiraTicket?: boolean
	readonly linearLookupError?: TicketLookupError
	readonly githubEnabled?: boolean
	readonly githubDisabledReason?: string
	readonly githubInputError?: string
	readonly selectedRepository?: (typeof REPOSITORIES)[number]
	readonly isFetchingGitHubPreview?: boolean
}

// The form the parent registers in the store, and the settings and submit state the section reads.
function useStaged(variant: Variant) {
	const form = useForm<NewTaskFormV2Input>({
		// SAFETY: the section reads only these fields of the form.
		defaultValues: {
			issueSource: variant.issueSource,
			ticketDescription: variant.ticketDescription ?? '',
			ticketId: variant.ticketId ?? '',
		} as NewTaskFormV2Input,
		errors: variant.formError ? { ticketId: { type: 'custom', message: variant.formError } } : undefined,
	})
	useSettingsStore.setState({
		linearEnabled: variant.linearEnabled ?? false,
		jiraEnabled: variant.jiraEnabled ?? false,
		linearNeedsReauth: variant.linearNeedsReauth ?? false,
		jiraNeedsReauth: false,
	})
	useNewTaskFormStore.setState({
		form,
		submitState: { isSubmitting: variant.isSubmitting ?? false, operations: [], createdTaskId: null },
	})
}

function Frame({ variant, children }: { variant: Variant; children: ReactNode }) {
	useStaged(variant)
	// A parent with a gap: the port draws a `contents` box where React drew a fragment.
	return <div className="flex flex-col gap-6">{children}</div>
}

const sectionProps = (variant: Variant) => ({
	isFetchingTicket: variant.isFetchingTicket ?? false,
	isFetchingJiraTicket: variant.isFetchingJiraTicket ?? false,
	linearLookupError: variant.linearLookupError ?? null,
	githubRepositories: REPOSITORIES,
	selectedGitHubRepository: variant.selectedRepository ?? null,
	githubPreview: null,
	isFetchingGitHubPreview: variant.isFetchingGitHubPreview ?? false,
	githubInputError: variant.githubInputError ?? null,
	githubEnabled: variant.githubEnabled ?? false,
	githubDisabledReason: variant.githubDisabledReason ?? null,
})

const react = (variant: Variant): Story => ({
	render: () => (
		<Frame variant={variant}>
			<IssueSourceSection
				{...sectionProps(variant)}
				onSelectGitHubRepository={noop}
				onGitHubIssueInputChange={noop}
				persistAxisPreferences={noop}
			/>
		</Frame>
	),
})
const port = (variant: Variant): Story => ({
	render: () => (
		<Frame variant={variant}>
			<Island component={IssueSourceSectionPort} props={sectionProps(variant)} islandKey="story-issue-source" />
		</Frame>
	),
})

const INLINE: Variant = { issueSource: 'inline' }
const INLINE_TEXT: Variant = { issueSource: 'inline', ticketDescription: 'Add a retry to the billing webhook.' }
const INLINE_SUBMITTING: Variant = { ...INLINE_TEXT, isSubmitting: true }
const LINEAR_CTA: Variant = { issueSource: 'linear' }
const LINEAR_REAUTH: Variant = { issueSource: 'linear', linearNeedsReauth: true }
const LINEAR_TICKET: Variant = { issueSource: 'linear', linearEnabled: true, ticketId: 'ENG-123' }
const LINEAR_FETCHING: Variant = { ...LINEAR_TICKET, isFetchingTicket: true }
const LINEAR_REQUIRED: Variant = {
	issueSource: 'linear',
	linearEnabled: true,
	formError: 'Linear ticket is required',
}
const LINEAR_LOOKUP: Variant = { ...LINEAR_TICKET, linearLookupError: LOOKUP_ERROR }
const JIRA_CTA: Variant = { issueSource: 'jira' }
const JIRA_TICKET: Variant = { issueSource: 'jira', jiraEnabled: true, ticketId: 'PROJ-42', isFetchingJiraTicket: true }
const JIRA_REQUIRED: Variant = { issueSource: 'jira', jiraEnabled: true, formError: 'Jira ticket is required' }
const GITHUB_DISABLED: Variant = { issueSource: 'github', githubDisabledReason: 'Install the GitHub App to continue.' }
const GITHUB: Variant = { issueSource: 'github', githubEnabled: true, ticketId: '123', selectedRepository: REPOSITORIES[0] }
const GITHUB_ERROR: Variant = {
	...GITHUB,
	githubInputError: 'That issue was not found in acme/web.',
	isFetchingGitHubPreview: true,
}
const GITHUB_UNSELECTED: Variant = { issueSource: 'github', githubEnabled: true }

export const ReactInline = react(INLINE)
export const PortInline = port(INLINE)
export const ReactInlineText = react(INLINE_TEXT)
export const PortInlineText = port(INLINE_TEXT)
export const ReactInlineSubmitting = react(INLINE_SUBMITTING)
export const PortInlineSubmitting = port(INLINE_SUBMITTING)
export const ReactLinearCta = react(LINEAR_CTA)
export const PortLinearCta = port(LINEAR_CTA)
export const ReactLinearReauth = react(LINEAR_REAUTH)
export const PortLinearReauth = port(LINEAR_REAUTH)
export const ReactLinearTicket = react(LINEAR_TICKET)
export const PortLinearTicket = port(LINEAR_TICKET)
export const ReactLinearFetching = react(LINEAR_FETCHING)
export const PortLinearFetching = port(LINEAR_FETCHING)
export const ReactLinearRequired = react(LINEAR_REQUIRED)
export const PortLinearRequired = port(LINEAR_REQUIRED)
export const ReactLinearLookup = react(LINEAR_LOOKUP)
export const PortLinearLookup = port(LINEAR_LOOKUP)
export const ReactJiraCta = react(JIRA_CTA)
export const PortJiraCta = port(JIRA_CTA)
export const ReactJiraTicket = react(JIRA_TICKET)
export const PortJiraTicket = port(JIRA_TICKET)
export const ReactJiraRequired = react(JIRA_REQUIRED)
export const PortJiraRequired = port(JIRA_REQUIRED)
export const ReactGithubDisabled = react(GITHUB_DISABLED)
export const PortGithubDisabled = port(GITHUB_DISABLED)
export const ReactGithub = react(GITHUB)
export const PortGithub = port(GITHUB)
export const ReactGithubError = react(GITHUB_ERROR)
export const PortGithubError = port(GITHUB_ERROR)
export const ReactGithubUnselected = react(GITHUB_UNSELECTED)
export const PortGithubUnselected = port(GITHUB_UNSELECTED)
