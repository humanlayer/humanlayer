import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'

const BASE_TIME = new Date(0)

const toolCall = (id: string, overrides: Partial<ConversationEvent>): ConversationEvent => ({
	id,
	sessionId: 'session-1',
	createdAt: BASE_TIME,
	eventType: 'tool_call',
	...overrides,
})

const grepCall = toolCall('grep-call', {
	toolName: 'Grep',
	toolId: 'grep-1',
	isCompleted: true,
	toolInputJson: JSON.stringify({ pattern: 'expiresIn|ttl', path: 'apps/api/src/auth/', output_mode: 'content' }),
})
const readCall = toolCall('read-call', {
	toolName: 'Read',
	toolId: 'read-1',
	isCompleted: true,
	toolInputJson: JSON.stringify({ file_path: 'apps/api/src/auth/tokens.ts' }),
})
const editCall = toolCall('edit-call', {
	toolName: 'Edit',
	toolId: 'edit-1',
	isCompleted: true,
	toolInputJson: JSON.stringify({
		file_path: 'apps/api/src/auth/tokens.ts',
		old_string: "expiresIn: '15m',",
		new_string: "expiresIn: '24h',",
	}),
})
const bashCall = toolCall('bash-call', {
	toolName: 'Bash',
	toolId: 'bash-1',
	isCompleted: true,
	toolInputJson: JSON.stringify({ command: 'bun run test --filter @humanlayer/api', description: 'Run auth tests' }),
})
const pendingBash = toolCall('bash-deploy-call', {
	toolName: 'Bash',
	toolId: 'bash-deploy',
	approvalStatus: 'pending',
	approvalId: 'approval-1',
	toolInputJson: JSON.stringify({ command: 'bun run deploy:production', description: 'Deploy to production' }),
})

export type ToolGroupCaseName = 'expanded' | 'collapsed' | 'single' | 'pending' | 'approving' | 'hidden'

export interface ToolGroupCase {
	readonly events: ConversationEvent[]
	readonly collapsed: boolean
	readonly approvingApprovalId?: string
	readonly denyingApprovalId?: string
	readonly approvalActionsHidden?: boolean
}

export const TOOL_GROUP_CASES: readonly ToolGroupCaseName[] = [
	'expanded',
	'collapsed',
	'single',
	'pending',
	'approving',
	'hidden',
]

export const toolGroupCase = (name: ToolGroupCaseName): ToolGroupCase => {
	switch (name) {
		case 'expanded':
			return { events: [grepCall, readCall, editCall, bashCall], collapsed: false }
		case 'collapsed':
			return { events: [grepCall, readCall, editCall, bashCall], collapsed: true }
		case 'single':
			return { events: [bashCall], collapsed: false }
		case 'pending':
			return { events: [grepCall, pendingBash], collapsed: true }
		case 'approving':
			return { events: [grepCall, pendingBash], collapsed: false, approvingApprovalId: 'approval-1' }
		case 'hidden':
			return { events: [grepCall, pendingBash], collapsed: false, approvalActionsHidden: true }
	}
}
