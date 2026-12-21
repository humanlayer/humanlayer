import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { findDocumentPath, type TaskDocument } from '@/lib/document-files'

import { Prose } from './Prose'

const TASK = 'aaaaaaaa-0000-4000-8000-000000000001'
const document: TaskDocument = { taskId: TASK, taskSlug: 'login-page', fileName: 'notes/plan.md' }
const artifact = (id: string, file_name: string) => ({
	id,
	task_id: TASK,
	file_name,
	storage_type: 's3',
	last_updated_at: 1n,
})
const own = [artifact('shot', 'screenshots/a.png'), artifact('mock', 'mocks/page.html')]

const { openInTask, navigate } = vi.hoisted(() => ({ openInTask: vi.fn(), navigate: vi.fn() }))

// The real hooks read synced data; these resolve paths the same way, over the files above.
vi.mock('@/hooks/useTaskDocumentFiles', () => {
	const find = (path: string) => findDocumentPath(path, document, { own, shared: [], ofTask: () => [] })
	return {
		useTaskDocumentFiles: () => ({ find, isReady: true }),
		useTaskDocumentImage: (_documentId: string, src: string) => {
			const file = find(src)
			const found = file.kind === 'task' ? file.artifact : undefined
			const url = found ? `https://files.test/${found.id}` : undefined
			return { kind: file.kind, artifact: found, url, isLoading: false, isError: false }
		},
	}
})
vi.mock('@/minimalist/lib/thread-panel', () => ({ useOpenInTask: () => openInTask, relink: () => ({}) }))
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }))
vi.mock('@/components/providers/SyncProvider', () => ({ useSync: () => ({}) }))
vi.mock('@/minimalist/lib/color-scheme', () => ({ useMinimalistDark: () => false }))

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe('a task document', () => {
	it('shows an image from its artifact, and names one the task does not have', () => {
		render(<Prose text="![shot](../screenshots/a.png) ![login](screenshots/gone.png)" documentId="plan" />)
		expect(screen.getByRole('img', { name: 'shot' })).toHaveAttribute('src', 'https://files.test/shot')
		expect(screen.getByRole('img', { name: /screenshots\/gone\.png/ })).not.toHaveAttribute('src')
	})

	it('opens the file a link names in the task', () => {
		render(<Prose text="See [the mockup](mocks/page.html)." documentId="plan" />)
		fireEvent.click(screen.getByRole('link', { name: 'the mockup' }))
		expect(openInTask).toHaveBeenCalledWith(TASK, { artifactId: 'mock' })
	})

	it('keeps a link as text when the task has no such file', () => {
		render(<Prose text="See [the code](src/app.ts)." documentId="plan" />)
		expect(screen.queryByRole('link')).toBeNull()
	})

	it('scrolls an anchor to the heading in another block, skipping one shown as removed', () => {
		render(
			<div>
				<div className="ablock">
					<Prose text="[jump](#setup)" documentId="plan" />
				</div>
				<div className="ablock removed">
					<Prose text="## Setup" documentId="plan" />
				</div>
				<div className="ablock">
					<Prose text="## Setup" documentId="plan" />
				</div>
			</div>,
		)
		const [removed, current] = screen.getAllByRole('heading', { name: 'Setup' })
		removed.scrollIntoView = vi.fn()
		current.scrollIntoView = vi.fn()
		fireEvent.click(screen.getByRole('link', { name: 'jump' }))
		expect(current.scrollIntoView).toHaveBeenCalled()
		expect(removed.scrollIntoView).not.toHaveBeenCalled()
	})
})
