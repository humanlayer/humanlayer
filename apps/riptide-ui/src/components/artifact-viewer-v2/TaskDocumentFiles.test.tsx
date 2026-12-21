import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { SyncContext } from '@/components/providers/SyncContext'
import type { SyncContextValue } from '@/components/providers/SyncProvider'
import { findDocumentPath, type TaskDocument } from '@/lib/document-files'

import { TaskDocumentFileLinks } from './TaskDocumentFiles'

const TASK = 'aaaaaaaa-0000-4000-8000-000000000001'
const document: TaskDocument = { taskId: TASK, taskSlug: 'login-page', fileName: 'plan.md' }
const own = [{ id: 'mock', task_id: TASK, file_name: 'mocks/page.html', storage_type: 's3', last_updated_at: 1n }]

const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }))

// The real hooks read synced data; these resolve paths the same way, over the files above.
vi.mock('@/hooks/useTaskDocumentFiles', () => {
	const find = (path: string) => findDocumentPath(path, document, { own, shared: [], ofTask: () => [] })
	return { useTaskDocumentFiles: () => ({ find, isReady: true }) }
})
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate, Link: () => null }))

afterEach(cleanup)

it('a link in a task document opens the file on its task page, and never a path the task has no file at', () => {
	render(
		<SyncContext value={{} as SyncContextValue}>
			<TaskDocumentFileLinks documentId="plan">
				<div
					className="ProseMirror"
					dangerouslySetInnerHTML={{
						__html: '<a href="src/app.ts">code</a><a href="mocks/page.html">mockup</a>',
					}}
				/>
			</TaskDocumentFileLinks>
		</SyncContext>,
	)
	// jsdom can't navigate, so a click that is not prevented would only look harmless here.
	const click = (name: string) => {
		const event = new MouseEvent('click', { bubbles: true, cancelable: true })
		fireEvent(screen.getByRole('link', { name }), event)
		return event.defaultPrevented
	}

	expect(click('code')).toBe(true)
	expect(navigate).not.toHaveBeenCalled()
	expect(click('mockup')).toBe(true)
	expect(navigate.mock.lastCall?.[0]).toMatchObject({ params: { taskId: TASK }, search: { artifactId: 'mock' } })
})
