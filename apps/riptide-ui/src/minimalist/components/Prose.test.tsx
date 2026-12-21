import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { findDocumentPath, type TaskDocument } from '@/lib/document-files'

import { Prose } from './Prose'

const TASK = 'aaaaaaaa-0000-4000-8000-000000000001'
const SOURCE = 'bbbbbbbb-0000-4000-8000-000000000002'
const document: TaskDocument = { taskId: TASK, taskSlug: 'login-page', fileName: 'notes/plan.md' }
const artifact = (id: string, file_name: string, former_names: string[] | null = null) => ({
	id,
	task_id: TASK,
	file_name,
	former_names,
	storage_type: 's3',
	last_updated_at: 1n,
})
const own = [
	artifact('shot', 'screenshots/a.png'),
	artifact('beside', 'notes/b.png'),
	artifact('moved', 'evidence/c.png', ['screenshots/c.png']),
	artifact('mock', 'mocks/page.html'),
]

const sourceBoard = { ...artifact('board', 'boards/home.html'), task_id: SOURCE }
const shared = [{ ...sourceBoard, file_name: 'design/home.html', sharedFrom: sourceBoard }]

const { openInTask, navigate } = vi.hoisted(() => ({ openInTask: vi.fn(), navigate: vi.fn() }))

// The real hooks read synced data; these resolve paths the same way, over the files above.
vi.mock('@/hooks/useTaskDocumentFiles', () => {
	const find = (path: string) => findDocumentPath(path, document, { own, shared, ofTask: () => [] })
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
vi.mock('@/minimalist/lib/thread-panel', () => ({ useOpenInTask: () => openInTask, relink: () => ({}) }))
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }))
vi.mock('@/components/providers/SyncProvider', () => ({ useSync: () => ({}) }))
vi.mock('@/minimalist/lib/color-scheme', () => ({ useMinimalistDark: () => false }))

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe('an image in a document', () => {
	it.each([
		['screenshots/a.png', 'shot'],
		['b.png', 'beside'],
		['../screenshots/a.png', 'shot'],
		['.humanlayer/tasks/login-page/screenshots/a.png', 'shot'],
		['/Users/me/app/.humanlayer/tasks/login-page/screenshots/a.png', 'shot'],
		[`~/.humanlayer/riptide/artifacts/${TASK}/screenshots/a.png`, 'shot'],
		['screenshots/c.png', 'moved'],
	])('shows %s from its artifact', (path, id) => {
		render(<Prose text={`![shot](${path})`} documentId="plan" />)
		expect(screen.getByRole('img', { name: 'shot' })).toHaveAttribute('src', `https://files.test/${id}`)
	})

	it('names a file the task does not have instead of showing a broken image', () => {
		render(<Prose text="![login](screenshots/gone.png)" documentId="plan" />)
		const note = screen.getByRole('img', { name: "Could not find screenshots/gone.png in the task's artifacts." })
		expect(note.tagName).toBe('SPAN')
		expect(note).toHaveTextContent('login')
	})

	it('says a file outside the task is on the host', () => {
		render(<Prose text="![](/tmp/shot.png)" documentId="plan" />)
		expect(
			screen.getByRole('img', {
				name: "/tmp/shot.png is on the host. Only images in the task's artifacts can be shown here.",
			}),
		).toHaveTextContent('shot.png')
	})

	it('loads a web address as written', () => {
		render(<Prose text="![logo](https://example.com/logo.png)" documentId="plan" />)
		expect(screen.getByRole('img', { name: 'logo' })).toHaveAttribute('src', 'https://example.com/logo.png')
	})
})

describe('a link in a document', () => {
	it('opens the file it names in the task', () => {
		render(<Prose text="See [the mockup](mocks/page.html)." documentId="plan" />)
		fireEvent.click(screen.getByRole('link', { name: 'the mockup' }))
		expect(openInTask).toHaveBeenCalledWith(TASK, { artifactId: 'mock' })
	})

	it('opens a file of a folder that another task shares in this task, as the file tree does', () => {
		render(<Prose text="See [the board](design/home.html)." documentId="plan" />)
		fireEvent.click(screen.getByRole('link', { name: 'the board' }))
		expect(openInTask).toHaveBeenCalledWith(TASK, { artifactId: 'board' })
	})

	it('stays text when the task has no such file', () => {
		render(<Prose text="See [the code](src/app.ts)." documentId="plan" />)
		expect(screen.queryByRole('link')).toBeNull()
		expect(screen.getByText('the code')).toHaveAttribute('title', 'src/app.ts')
	})

	it('leaves web addresses and anchors alone', () => {
		render(<Prose text="[docs](https://example.com) and [below](#results)" documentId="plan" />)
		expect(screen.getByRole('link', { name: 'docs' })).toHaveAttribute('target', '_blank')
		expect(screen.getByRole('link', { name: 'below' })).toHaveAttribute('href', '#results')
	})

	it('keeps a web address to a task folder a web link', () => {
		const href = 'https://github.com/acme/app/blob/main/.humanlayer/tasks/login-page/mocks/page.html'
		render(<Prose text={`[on GitHub](${href})`} documentId="plan" />)
		const link = screen.getByRole('link', { name: 'on GitHub' })
		expect(link).toHaveAttribute('href', href)
		expect(link).toHaveAttribute('target', '_blank')
	})

	it('scrolls an anchor to the heading with that GitHub slug', () => {
		render(<Prose text={'[jump](#heading-two)\n\n# Heading one\n\n## Heading two\n'} documentId="plan" />)
		const heading = screen.getByRole('heading', { name: 'Heading two' })
		heading.scrollIntoView = vi.fn()
		const click = new MouseEvent('click', { bubbles: true, cancelable: true })
		fireEvent(screen.getByRole('link', { name: 'jump' }), click)
		expect(heading.scrollIntoView).toHaveBeenCalled()
		expect(click.defaultPrevented).toBe(true)
	})

	it('scrolls to a heading in another block of the document', () => {
		render(
			<div>
				<div className="ablock">
					<Prose text="[jump](#heading-two)" documentId="plan" />
				</div>
				<div className="ablock">
					<Prose text="## Heading two" documentId="plan" />
				</div>
			</div>,
		)
		const heading = screen.getByRole('heading', { name: 'Heading two' })
		heading.scrollIntoView = vi.fn()
		const click = new MouseEvent('click', { bubbles: true, cancelable: true })
		fireEvent(screen.getByRole('link', { name: 'jump' }), click)
		expect(heading.scrollIntoView).toHaveBeenCalled()
		expect(click.defaultPrevented).toBe(true)
	})
})

describe('an anchor while Show changes is on', () => {
	it('skips a heading shown as removed, which is no longer in the document', () => {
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

describe('a message', () => {
	it('keeps images and bare paths as written', () => {
		render(<Prose text="![shot](screenshots/a.png) [the mockup](mocks/page.html)" />)
		expect(screen.getByRole('img', { name: 'shot' })).toHaveAttribute('src', 'screenshots/a.png')
		expect(screen.queryByRole('link')).toBeNull()
	})
})
