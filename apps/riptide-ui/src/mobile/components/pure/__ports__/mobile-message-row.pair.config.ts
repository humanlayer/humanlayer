import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'

const BASE_TIME = new Date(0)

const event = (id: string, overrides: Partial<ConversationEvent> & Pick<ConversationEvent, 'eventType'>) => ({
	id,
	sessionId: 'session-1',
	createdAt: BASE_TIME,
	...overrides,
})

const bashCall = event('bash-1', {
	eventType: 'tool_call',
	toolName: 'Bash',
	isCompleted: true,
	toolInputJson: JSON.stringify({
		command: "find apps/riptide-ui/src/mobile -type f -name '*.tsx' | xargs grep -l 'toLocaleTimeString'",
		description: 'Locate timestamp formatters in the mobile tree',
	}),
})

const bashResult = event('bash-1-result', {
	eventType: 'tool_result',
	toolResultForId: 'bash-1',
	toolResultContent:
		'apps/riptide-ui/src/mobile/components/pure/MobileMessageRow.tsx\napps/riptide-ui/src/mobile/components/pure/MobileSessionRow.tsx\n\n(exit code: 0)',
})

const pendingBash = event('bash-pending', {
	eventType: 'tool_call',
	toolName: 'Bash',
	approvalStatus: 'pending',
	approvalId: 'approval-1',
	toolInputJson: JSON.stringify({
		command: 'bun run deploy:production --env=prod --tag=v2.4.1',
		description: 'Deploy tagged build to production',
	}),
})

const SUGGESTIONS = [
	{
		type: 'addRules',
		rules: [{ toolName: 'Bash', ruleContent: 'bun run deploy:production:*' }],
		behavior: 'allow',
		destination: 'localSettings',
	},
]

export type MessageRowCaseName =
	| 'user'
	| 'userWithSender'
	| 'assistant'
	| 'thinkingCollapsed'
	| 'thinkingExpanded'
	| 'bashCollapsed'
	| 'bashExpanded'
	| 'readExpanded'
	| 'grepCollapsed'
	| 'mcpExpanded'
	| 'unknownToolExpanded'
	| 'pendingCollapsed'
	| 'pendingExpanded'
	| 'pendingApproving'
	| 'pendingDenying'
	| 'pendingSuggestions'
	| 'pendingHidden'

export interface MessageRowCase {
	readonly event: ConversationEvent
	readonly toolResult?: ConversationEvent
	readonly expanded: boolean
	readonly showSenderName?: boolean
	readonly approvalActionsHidden?: boolean
	readonly isApproving?: boolean
	readonly isDenying?: boolean
}

export const messageRowCase = (name: MessageRowCaseName): MessageRowCase => {
	switch (name) {
		case 'user':
			return {
				expanded: false,
				event: event('user-1', {
					eventType: 'message',
					role: 'user',
					content:
						'Can you switch the timestamps to the local timezone? Also make the relative label read from the same helper.',
				}),
			}
		case 'userWithSender':
			return {
				expanded: false,
				showSenderName: true,
				event: event('user-2', {
					eventType: 'message',
					role: 'user',
					content: 'Ship it.',
					sender: { displayName: 'Anna Chen', initials: 'AC' },
				}),
			}
		case 'assistant':
			return {
				expanded: false,
				event: event('assistant-1', {
					eventType: 'message',
					role: 'assistant',
					content:
						'Good catch, this is a real bug.\n\n1. Read **MobileMessageRow.tsx** and **MobileSessionRow.tsx**.\n2. Pull the formatting into one `formatEventTime` helper.\n3. Update both call sites.',
				}),
			}
		case 'thinkingCollapsed':
			return {
				expanded: false,
				event: event('thinking-1', {
					eventType: 'thinking',
					role: 'assistant',
					content:
						'Let me think about where the two timestamps are computed.\n\nI should grep for both before editing.',
				}),
			}
		case 'thinkingExpanded':
			return {
				expanded: true,
				event: event('thinking-2', {
					eventType: 'thinking',
					role: 'assistant',
					content:
						'Let me think about where the two timestamps are computed.\n\nI should grep for both before editing.',
				}),
			}
		case 'bashCollapsed':
			return { expanded: false, event: bashCall, toolResult: bashResult }
		case 'bashExpanded':
			return { expanded: true, event: bashCall, toolResult: bashResult }
		case 'readExpanded':
			return {
				expanded: true,
				event: event('read-1', {
					eventType: 'tool_call',
					toolName: 'Read',
					isCompleted: true,
					toolInputJson: JSON.stringify({
						file_path: '/work/apps/riptide-ui/src/mobile/utils/formatEventTime.ts',
					}),
				}),
				toolResult: event('read-1-result', {
					eventType: 'tool_result',
					toolResultContent: 'line one\nline two\nline three',
				}),
			}
		case 'grepCollapsed':
			return {
				expanded: false,
				event: event('grep-1', {
					eventType: 'tool_call',
					toolName: 'Grep',
					isCompleted: true,
					toolInputJson: JSON.stringify({ pattern: 'toLocaleTimeString', path: 'apps/riptide-ui/src' }),
				}),
			}
		case 'mcpExpanded':
			return {
				expanded: true,
				event: event('mcp-1', {
					eventType: 'tool_call',
					toolName: 'mcp__linear__get_issue',
					isCompleted: true,
					toolInputJson: JSON.stringify({ id: 'ENG-1234' }),
				}),
				toolResult: event('mcp-1-result', {
					eventType: 'tool_result',
					toolResultContent: 'Issue ENG-1234: Fix timestamps',
				}),
			}
		case 'unknownToolExpanded':
			return {
				expanded: true,
				event: event('unknown-1', {
					eventType: 'tool_call',
					toolName: 'FancyNewTool',
					isCompleted: true,
					toolInputJson: JSON.stringify({ target: 'somewhere', mode: 'fast' }),
				}),
			}
		case 'pendingCollapsed':
			return { expanded: false, event: pendingBash }
		case 'pendingExpanded':
			return { expanded: true, event: pendingBash }
		case 'pendingApproving':
			return { expanded: true, event: pendingBash, isApproving: true }
		case 'pendingDenying':
			return { expanded: true, event: pendingBash, isDenying: true }
		case 'pendingSuggestions':
			return { expanded: true, event: { ...pendingBash, suggestions: SUGGESTIONS } }
		case 'pendingHidden':
			return { expanded: true, event: pendingBash, approvalActionsHidden: true }
	}
}

export const MESSAGE_ROW_CASES: readonly MessageRowCaseName[] = [
	'user',
	'userWithSender',
	'assistant',
	'thinkingCollapsed',
	'thinkingExpanded',
	'bashCollapsed',
	'bashExpanded',
	'readExpanded',
	'grepCollapsed',
	'mcpExpanded',
	'unknownToolExpanded',
	'pendingCollapsed',
	'pendingExpanded',
	'pendingApproving',
	'pendingDenying',
	'pendingSuggestions',
	'pendingHidden',
]
