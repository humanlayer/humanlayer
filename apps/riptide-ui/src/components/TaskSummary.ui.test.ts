import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import type { TaskSummaryTask } from './TaskSummary'
import { TaskSummaryPure } from './TaskSummary.ui'

const TASK: TaskSummaryTask = {
	id: 'task-1',
	name: 'Implement task summary cleanup',
	slug: null,
	default_working_directory: '/Users/demo/projects/syncopate',
	organization_id: 'org-1',
	resource_owner_user_id: 'user-1',
	workspace_state: null,
	workspace_spec: null,
	auto_advance_questions_to_research: false,
	auto_advance_research_to_design: false,
	auto_advance_plan_to_worktree: false,
	auto_advance_worktree_to_implementation: false,
	auto_advance_implementation_to_pr: false,
	slack_notifications_muted: false,
}

type Props = Parameters<typeof HtmlServer.renderToHtml<typeof TaskSummaryPure>>[1]

const BASE: Props = {
	task: TASK,
	workspaceView: null,
	recentDirectories: [],
	nextStepType: null,
	hideActionsAndArtifacts: false,
	isSharedWithOrg: false,
	isOwner: true,
	showSlackNotificationControl: false,
	slackNotificationsMuted: false,
	isEditHidden: false,
	isCreateSessionHidden: false,
	participantMembers: [],
	canReassignOwner: false,
	displayWorkingDirectory: TASK.default_working_directory,
	canToggleTerminal: false,
	isTerminalOpen: false,
}

const render = (props: Partial<Props>) =>
	Effect.runPromise(
		HtmlServer.renderToHtml(TaskSummaryPure, { ...BASE, ...props }).pipe(Effect.map(({ html }) => html)),
	)

it('draws the task name, directory and the create session button', async () => {
	const html = await render({})
	expect(html).toContain('Task Name')
	expect(html).toContain('Implement task summary cleanup')
	expect(html).toContain('aria-label="Rename task"')
	expect(html).toContain('aria-label="Task actions"')
	expect(html).toContain('Default Directory')
	expect(html).toContain('/Users/demo/projects/syncopate')
	expect(html).toContain('aria-label="Copy directory"')
	expect(html).toContain('Create Session')
	expect(html).not.toContain('Slack notifications')
})

it('hides the edit controls and shows the read-only badge for a reader', async () => {
	const html = await render({ isOwner: false, isEditHidden: true, isCreateSessionHidden: true })
	expect(html).toContain('READ-ONLY')
	expect(html).not.toContain('aria-label="Rename task"')
	expect(html).not.toContain('Default Directory')
	expect(html).not.toContain('Create Session')
})

it('shows the badges, the ticket button and the next step', async () => {
	const html = await render({
		isSharedWithOrg: true,
		nextStepType: 'research',
		task: { ...TASK, workflow_type: 'prd_tdd', ticket_id: 'ENG-1', ticket_url: 'https://example.com/ENG-1' },
	})
	expect(html).toContain('PRD/TDD')
	expect(html).toContain('SHARED WITH ORG')
	expect(html).toContain('ENG-1')
	expect(html).toContain('⌘+Shift+Enter')
})

it('draws the Slack control only when asked, with the muted bell', async () => {
	expect(await render({ showSlackNotificationControl: true })).toContain('lucide-bell')
	const muted = await render({ showSlackNotificationControl: true, slackNotificationsMuted: true })
	expect(muted).toContain('lucide-bell-off')
})

it('shows "Not set" and no directory buttons without a directory', async () => {
	const html = await render({ displayWorkingDirectory: null })
	expect(html).toContain('Not set')
	expect(html).not.toContain('aria-label="Copy directory"')
})
