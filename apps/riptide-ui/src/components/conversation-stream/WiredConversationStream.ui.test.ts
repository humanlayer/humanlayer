import type { AgentEventGroup, ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { describe, expect, test } from 'vitest'

import {
	type ExpansionSnapshot,
	NO_STICKY,
	type StickyContext,
	stickyOf,
	streamDerivedOf,
} from './WiredConversationStream.ui'

const event = (id: string, fields: Partial<ConversationEvent>): ConversationEvent => ({
	id,
	sessionId: 's1',
	eventType: 'message',
	createdAt: new Date(2026, 0, 1, 0, 0, Number(id.replace(/\D/g, '')) || 0),
	...fields,
})

const none: ExpansionSnapshot = {
	expandedAgents: new Set(),
	expandedWorkBlocks: new Set(),
	expandedCompactions: new Set(),
	compactionRevealCounts: new Map(),
}

const user = event('e1', { role: 'user', content: 'hi' })
const thinking = event('e2', { eventType: 'thinking' })
const tool = event('e3', { eventType: 'tool_call', toolId: 't1', toolName: 'Bash' })
const reply = event('e4', { role: 'assistant', content: 'done' })

describe('streamDerivedOf', () => {
	test('folds a run of work events into one working block', () => {
		const derived = streamDerivedOf([user, thinking, tool, reply], new Map(), none)
		expect(derived.virtualItems.map((item) => item.type)).toEqual(['event', 'workblock', 'event'])
		expect(derived.visibleNavigationItems.map((item) => `${item.type}:${item.id}`)).toEqual([
			'event:e1',
			'workblock:work-e2',
			'event:e4',
		])
		expect(derived.visibleEventIndex.get('work-e2')).toBe(1)
		expect(derived.visibleEventIndex.get('e4')).toBe(2)
	})

	test('an expanded block lists its rows under the block, nested one level', () => {
		const derived = streamDerivedOf([user, thinking, tool, reply], new Map(), {
			...none,
			expandedWorkBlocks: new Set(['work-e2']),
		})
		expect(derived.visibleNavigationItems.map((item) => item.id)).toEqual(['e1', 'work-e2', 'e2', 'e3', 'e4'])
		expect(derived.visibleNavigationItems.find((item) => item.id === 'e2')?.parentBlockId).toBe('work-e2')
	})

	test('an expanded agent group lists its sub-agent rows but not their tool results', () => {
		const agent = event('e5', { eventType: 'tool_call', toolId: 'a1', toolName: 'Task' })
		const sub = event('e6', { eventType: 'tool_call', toolId: 't2', toolName: 'Read' })
		const subResult = event('e7', { eventType: 'tool_result' })
		const group: AgentEventGroup = {
			parentAgent: agent,
			subAgentEvents: [sub, subResult],
			toolCallCount: 1,
			latestEvent: sub,
			hasPendingApproval: false,
		}
		const groups = new Map([['a1', group]])
		const folded = streamDerivedOf([user, agent], groups, none)
		expect(folded.visibleNavigationItems.map((item) => `${item.type}:${item.id}`)).toEqual([
			'event:e1',
			'agentgroup:e5',
		])
		const expanded = streamDerivedOf([user, agent], groups, { ...none, expandedAgents: new Set(['a1']) })
		expect(expanded.visibleNavigationItems.map((item) => `${item.type}:${item.id}`)).toEqual([
			'event:e1',
			'agentgroup:e5',
			'subevent:e6',
		])
	})

	test('keeps the result while the arguments are the same objects', () => {
		const events = [user, reply]
		const groups = new Map<string, AgentEventGroup>()
		expect(streamDerivedOf(events, groups, none)).toBe(streamDerivedOf(events, groups, none))
		expect(streamDerivedOf(events, groups, none)).not.toBe(streamDerivedOf(events, groups, { ...none }))
	})
})

describe('stickyOf', () => {
	const derived = streamDerivedOf([user, thinking, tool, reply], new Map(), {
		...none,
		expandedWorkBlocks: new Set(['work-e2']),
	})
	const rows = [0, 1, 2, 3].map((index) => ({
		key: index,
		index,
		start: index * 100,
		end: index * 100 + 100,
		size: 100,
		lane: 0,
	}))
	const scrolledTo = (el: HTMLElement, scrollTop: number) => {
		Object.defineProperty(el, 'scrollTop', { value: scrollTop, configurable: true })
	}
	const context = (): StickyContext => ({
		el: document.createElement('div'),
		virtualizer: {
			getOffsetForIndex: (index) => [rows[index]?.start ?? 0, 'start'],
			getVirtualItems: () => rows,
		},
		virtualItems: derived.virtualItems,
		visibleEventIndex: derived.visibleEventIndex,
		latestUserMessage: user,
		expandedAgents: new Set(),
		agentGroups: new Map(),
		suppressedPinnedUser: { current: null },
		pinnedUserRow: { current: null },
		pinnedBlock: { current: null },
	})

	test('pins nothing at the top', () => {
		expect(stickyOf(context())).toEqual(NO_STICKY)
	})

	test('pins the latest prompt and the block above the first row that is still in view', () => {
		const pinned = context()
		scrolledTo(pinned.el, 250)
		expect(stickyOf(pinned)).toEqual({ ...NO_STICKY, userEventId: 'e1', blockId: 'work-e2' })
	})

	test('keeps a suppressed prompt hidden until the reader scrolls down past it', () => {
		const pinned = context()
		scrolledTo(pinned.el, 250)
		pinned.suppressedPinnedUser.current = { id: 'e1', scrollTop: null }
		expect(stickyOf(pinned).userEventId).toBeNull()
		expect(pinned.suppressedPinnedUser.current?.scrollTop).toBe(250)
		scrolledTo(pinned.el, 260)
		expect(stickyOf(pinned).userEventId).toBe('e1')
		expect(pinned.suppressedPinnedUser.current).toBeNull()
	})
})
