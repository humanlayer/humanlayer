import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SyncContext } from '@/components/providers/SyncContext'
import type { SyncContextValue } from '@/components/providers/SyncProvider'
import { SessionDetailContext } from '@/components/session-detail/session-detail-context'
import { documentPath, findDocumentFile, type TaskDocument } from '@/lib/document-files'

import { TaskDocumentFileLinks, TaskDocumentImage } from './TaskDocumentFiles'

const TASK = 'aaaaaaaa-0000-4000-8000-000000000001'
const SOURCE = 'bbbbbbbb-0000-4000-8000-000000000002'
const document: TaskDocument = { taskId: TASK, taskSlug: 'login-page', fileName: 'plan.md' }
const artifact = (id: string, task_id: string, file_name: string) => ({
	id,
	task_id,
	file_name,
	storage_type: 's3',
	last_updated_at: 1n,
})
const own = [artifact('shot', TASK, 'screenshots/a.png'), artifact('mock', TASK, 'mocks/page.html')]
const sourceShot = artifact('source-shot', SOURCE, 'screenshots/b.png')
const shared = [{ ...sourceShot, file_name: 'design/b.png', sharedFrom: sourceShot }]

const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }))

// The real hooks read synced data; these resolve paths the same way, over the files above.
vi.mock('@/hooks/useTaskDocumentFiles', () => {
	const find = (path: string) => {
		const target = documentPath(path, document)
		if (target.kind !== 'task') return target
		return { kind: 'task', artifact: findDocumentFile(target, document, { own, shared, ofTask: () => [] }) }
	}
	return {
		useTaskDocumentFiles: () => ({ find, isReady: true }),
		useTaskDocumentImage: (_documentId: string, src: string) => {
			const file = find(src)
			const found = file.kind === 'task' ? file.artifact : undefined
			return {
				kind: file.kind,
				artifact: found,
				url: found ? `https://files.test/${found.id}` : undefined,
				isLoading: false,
				isError: false,
			}
		},
	}
})
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate, Link: () => null }))

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe('TaskDocumentImage', () => {
	it('shows the artifact the path names', () => {
		render(<TaskDocumentImage documentId="plan" src="./screenshots/a.png" alt="Login" />)
		expect(screen.getAllByRole('img', { name: 'Login' })[0]).toHaveAttribute('src', 'https://files.test/shot')
	})

	it('shows a file of a shared folder from the task it comes from', () => {
		render(<TaskDocumentImage documentId="plan" src="design/b.png" alt="Design" />)
		expect(screen.getAllByRole('img', { name: 'Design' })[0]).toHaveAttribute(
			'src',
			'https://files.test/source-shot',
		)
	})

	it('names a file the task does not have instead of showing a broken image', () => {
		render(<TaskDocumentImage documentId="plan" src="screenshots/gone.png" alt="" />)
		const chip = screen.getByTestId('unshown-image-chip')
		expect(chip).toHaveTextContent('gone.png')
		expect(chip).toHaveAttribute('title', "Could not find screenshots/gone.png in the task's artifacts.")
	})
})

describe('TaskDocumentFileLinks', () => {
	const sync = {} as SyncContextValue
	const renderDocument = (markdownLinks: string, sessionTaskId?: string) => {
		const handleArtifactClick = vi.fn()
		const session = sessionTaskId
			? ({ session: { task_id: sessionTaskId }, artifactPanel: { handleArtifactClick } } as never)
			: null
		render(
			<SyncContext value={sync}>
				<SessionDetailContext value={session}>
					<TaskDocumentFileLinks documentId="plan">
						<div className="ProseMirror" dangerouslySetInnerHTML={{ __html: markdownLinks }} />
					</TaskDocumentFileLinks>
				</SessionDetailContext>
			</SyncContext>,
		)
		return handleArtifactClick
	}

	it('opens a linked file of the task on its task page', () => {
		renderDocument('<a href="mocks/page.html" target="_blank">mockup</a>')
		const click = fireEvent.click(screen.getByRole('link', { name: 'mockup' }))
		expect(click).toBe(false)
		expect(navigate).toHaveBeenCalledWith({
			to: '/tasks/$taskId',
			params: { taskId: TASK },
			search: { artifactId: 'mock' },
		})
	})

	it('opens it in the session side panel when the session is in that task', () => {
		const handleArtifactClick = renderDocument('<a href="mocks/page.html">mockup</a>', TASK)
		fireEvent.click(screen.getByRole('link', { name: 'mockup' }))
		expect(handleArtifactClick).toHaveBeenCalledWith('mock')
		expect(navigate).not.toHaveBeenCalled()
	})

	it('leaves web addresses, anchors and missing files to the browser', () => {
		renderDocument('<a href="https://example.com">docs</a><a href="#top">top</a><a href="src/app.ts">code</a>')
		for (const name of ['docs', 'top', 'code']) {
			expect(clickLeftToBrowser(screen.getByRole('link', { name }))).toBe(true)
		}
		expect(navigate).not.toHaveBeenCalled()
	})

	it('does nothing without the app data, as on a public share link', () => {
		render(
			<TaskDocumentFileLinks documentId="plan">
				<a href="mocks/page.html">mockup</a>
			</TaskDocumentFileLinks>,
		)
		expect(clickLeftToBrowser(screen.getByRole('link', { name: 'mockup' }))).toBe(true)
	})
})

/** Whether a click reaches the page with its default action intact. The test stops it there, as jsdom can't navigate. */
function clickLeftToBrowser(link: HTMLElement): boolean {
	let leftToBrowser = false
	const stop = (event: Event) => {
		leftToBrowser = !event.defaultPrevented
		event.preventDefault()
	}
	window.addEventListener('click', stop)
	fireEvent.click(link)
	window.removeEventListener('click', stop)
	return leftToBrowser
}
