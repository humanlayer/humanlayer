import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe('links in a task document', () => {
	const renderDocument = (html: string) =>
		render(
			<SyncContext value={{} as SyncContextValue}>
				<TaskDocumentFileLinks documentId="plan">
					<div className="ProseMirror" dangerouslySetInnerHTML={{ __html: html }} />
				</TaskDocumentFileLinks>
			</SyncContext>,
		)

	it('open a file of the task on its task page', () => {
		renderDocument('<a href="mocks/page.html" target="_blank">mockup</a>')
		expect(clickLeftToBrowser(screen.getByRole('link', { name: 'mockup' }))).toBe(false)
		expect(navigate.mock.lastCall?.[0]).toMatchObject({ params: { taskId: TASK }, search: { artifactId: 'mock' } })
	})

	it('leave web addresses to the browser, and do not follow a path the task has no file at', () => {
		renderDocument(
			'<a href="https://example.com" target="_blank">docs</a><a href="#top">top</a>' +
				'<a href="src/app.ts" target="_blank">code</a><a href="/Users/me/app/x.ts">host</a>',
		)
		for (const name of ['docs', 'top']) expect(clickLeftToBrowser(screen.getByRole('link', { name }))).toBe(true)
		// Following these would open a page of the app.
		for (const name of ['code', 'host']) {
			expect(clickLeftToBrowser(screen.getByRole('link', { name }))).toBe(false)
			expect(clickLeftToBrowser(screen.getByRole('link', { name }), 'auxClick')).toBe(false)
		}
		expect(navigate).not.toHaveBeenCalled()
	})
})

/** Whether a click, or a middle click, reaches the page with its default action intact. The test stops it there, as jsdom can't navigate. */
function clickLeftToBrowser(link: HTMLElement, click: 'click' | 'auxClick' = 'click'): boolean {
	const type = click === 'click' ? 'click' : 'auxclick'
	let leftToBrowser = false
	const stop = (event: Event) => {
		leftToBrowser = !event.defaultPrevented
		event.preventDefault()
	}
	window.addEventListener(type, stop)
	fireEvent(link, new MouseEvent(type, { bubbles: true, cancelable: true, button: type === 'click' ? 0 : 1 }))
	window.removeEventListener(type, stop)
	return leftToBrowser
}
