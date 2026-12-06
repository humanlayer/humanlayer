import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { SyncContext } from '@/components/providers/SyncContext'
import type { SyncContextValue } from '@/components/providers/SyncProvider'
import type { TaskArtifactReference } from '@/lib/task-artifact-path'

import { MobileMessageRow } from './MobileMessageRow'
import { MobileThinkingRow } from './MobileThinkingRow'

vi.mock('@/hooks/useTaskArtifactUrl', () => ({
	useTaskArtifactUrl: ({ fileName, taskSlug, taskId }: TaskArtifactReference) => ({
		artifact: { id: `artifact-${fileName}`, task_id: 'task-1', last_updated_at: null },
		url: `https://s3.test/${taskSlug ?? taskId ?? 'route-task'}/${encodeURIComponent(fileName)}`,
		error: null,
		isLoading: false,
	}),
}))

const MARKDOWN = `Here are the images:

![the logo](/home/me/repo/.humanlayer/tasks/slug/logo.png)

![spark](/tmp/x.png)

![badge](https://example.test/badge.png)`

const RENDER_TIMEOUT = { timeout: 5000 }

function event(overrides: Partial<ConversationEvent>): ConversationEvent {
	return {
		id: 'event-1',
		sessionId: 'session-1',
		eventType: 'message',
		createdAt: new Date('2026-11-30T12:00:00Z'),
		role: 'assistant',
		content: MARKDOWN,
		...overrides,
	}
}

function withSync(children: ReactNode) {
	return <SyncContext value={{} as SyncContextValue}>{children}</SyncContext>
}

async function expectFileImagesShown() {
	expect(await screen.findByRole('img', { name: 'the logo' }, RENDER_TIMEOUT)).toHaveAttribute(
		'src',
		'https://s3.test/slug/logo.png',
	)
	expect(screen.getByRole('img', { name: 'badge' })).toHaveAttribute('src', 'https://example.test/badge.png')

	expect(screen.queryByRole('img', { name: 'spark' })).toBeNull()
	expect(screen.getByText('x.png')).toBeInTheDocument()
	expect(screen.getByText('spark')).toBeInTheDocument()
	expect(screen.getByText(/This image is on the host/)).toBeInTheDocument()
}

describe('mobile agent messages with markdown images', () => {
	it('shows task images, says host images are on the host, and keeps web images', async () => {
		render(
			withSync(
				<MobileMessageRow
					event={event({})}
					onApprove={vi.fn()}
					onDeny={vi.fn()}
					onApproveWithSuggestions={vi.fn()}
					onCancelDeny={vi.fn()}
					isExpanded={false}
					onToggleExpand={vi.fn()}
				/>,
			),
		)

		await expectFileImagesShown()
	})

	it('does the same in expanded thinking', async () => {
		render(
			withSync(
				<MobileThinkingRow
					event={event({ eventType: 'thinking' })}
					durationSeconds={3}
					isStreaming={false}
					isExpanded
					onToggleExpand={vi.fn()}
				/>,
			),
		)

		await expectFileImagesShown()
	})
})
