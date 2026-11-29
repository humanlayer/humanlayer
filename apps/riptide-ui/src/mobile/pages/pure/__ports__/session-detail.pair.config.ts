import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'

import type { MobileQueuedMessage } from '@/mobile/components/pure/MobileQueuedMessages'

const at = (seconds: number) => new Date(Date.UTC(2026, 0, 1, 12, 0, seconds))

const grepCall: ConversationEvent = {
	id: 'evt-grep',
	sessionId: 'session-1',
	createdAt: at(2),
	eventType: 'tool_call',
	toolName: 'Grep',
	toolId: 'grep-1',
	isCompleted: true,
	toolInputJson: JSON.stringify({ pattern: 'expiresIn|ttl', path: 'src/auth/', output_mode: 'content' }),
}
const grepResult: ConversationEvent = {
	id: 'evt-grep-result',
	sessionId: 'session-1',
	createdAt: at(3),
	eventType: 'tool_result',
	toolId: 'grep-1',
	toolResultForId: 'evt-grep',
	toolResultContent: 'src/auth/tokens.ts:12:  expiresIn: "15m",',
}

const userEvent: ConversationEvent = {
	id: 'evt-user',
	sessionId: 'session-1',
	createdAt: at(0),
	eventType: 'message',
	role: 'user',
	content: 'Fix the token expiry issue.',
}

export const MESSAGE_EVENTS: ConversationEvent[] = [
	userEvent,
	{
		id: 'evt-assistant',
		sessionId: 'session-1',
		createdAt: at(1),
		eventType: 'message',
		role: 'assistant',
		content: "I'll look at the token configuration.",
	},
	grepCall,
	grepResult,
	{
		id: 'evt-done',
		sessionId: 'session-1',
		createdAt: at(4),
		eventType: 'message',
		role: 'assistant',
		content: 'Both tokens were set to 15 minutes.',
	},
]

export const TOOL_RESULTS = { 'grep-1': grepResult }

export const PENDING_EVENTS: ConversationEvent[] = [
	userEvent,
	{
		id: 'evt-deploy',
		sessionId: 'session-1',
		createdAt: at(5),
		eventType: 'tool_call',
		toolName: 'Bash',
		toolId: 'bash-1',
		approvalStatus: 'pending',
		approvalId: 'approval-1',
		toolInputJson: JSON.stringify({ command: 'bun run deploy', description: 'Deploy to production' }),
	},
]

export const QUEUED: MobileQueuedMessage[] = [
	{ id: 'q1', content: 'Then run the auth suite.' },
	{ id: 'q2', content: 'And update the docs.' },
]

export type SessionDetailCaseName = 'empty' | 'messages' | 'pending' | 'queued'
