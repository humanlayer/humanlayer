import { MarkdownViewerV2, useMarkdownViewerV2Editor } from '@humanlayer/ui/artifact-viewer-v2'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SyncContext } from '@/components/providers/SyncContext'
import type { SyncContextValue } from '@/components/providers/SyncProvider'
import { SessionDetailContext } from '@/components/session-detail/session-detail-context'
import { findDocumentPath, type TaskDocument } from '@/lib/document-files'

import { TaskDocumentFileLinks, TaskDocumentImage, useTaskDocumentImageRenderer } from './TaskDocumentFiles'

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

	it('opens a file of a folder that another task shares in this task, as the file tree does', () => {
		renderDocument('<a href="design/b.png">design</a>')
		fireEvent.click(screen.getByRole('link', { name: 'design' }))
		expect(navigate).toHaveBeenCalledWith({
			to: '/tasks/$taskId',
			params: { taskId: TASK },
			search: { artifactId: 'source-shot' },
		})
	})

	it('opens it in the session side panel when the session is in that task', () => {
		const handleArtifactClick = renderDocument('<a href="mocks/page.html">mockup</a>', TASK)
		fireEvent.click(screen.getByRole('link', { name: 'mockup' }))
		expect(handleArtifactClick).toHaveBeenCalledWith('mock')
		expect(navigate).not.toHaveBeenCalled()
	})

	it('leaves web addresses and anchors to the browser', () => {
		renderDocument('<a href="https://example.com" target="_blank">docs</a><a href="#top">top</a>')
		for (const name of ['docs', 'top']) {
			expect(clickLeftToBrowser(screen.getByRole('link', { name }))).toBe(true)
			expect(clickLeftToBrowser(screen.getByRole('link', { name }), 'auxClick')).toBe(true)
		}
		expect(navigate).not.toHaveBeenCalled()
	})

	it('does not follow a path the task has no file at, which would open a page of the app', () => {
		renderDocument('<a href="src/app.ts" target="_blank">code</a><a href="/Users/me/app/x.ts">host</a>')
		for (const name of ['code', 'host']) {
			expect(clickLeftToBrowser(screen.getByRole('link', { name }))).toBe(false)
			expect(clickLeftToBrowser(screen.getByRole('link', { name }), 'auxClick')).toBe(false)
		}
		expect(navigate).not.toHaveBeenCalled()
	})

	it('opens a file that a rendered document links to as folder/file', async () => {
		function Document() {
			const editor = useMarkdownViewerV2Editor({ content: 'See [the mockup](mocks/page.html).\n' })
			return <MarkdownViewerV2 editor={editor} />
		}
		render(
			<SyncContext value={sync}>
				<TaskDocumentFileLinks documentId="plan">
					<Document />
				</TaskDocumentFileLinks>
			</SyncContext>,
		)
		fireEvent.click(await screen.findByRole('link', { name: 'the mockup' }))
		expect(navigate).toHaveBeenCalledWith({
			to: '/tasks/$taskId',
			params: { taskId: TASK },
			search: { artifactId: 'mock' },
		})
	})

	it('does not follow a path to a file without the app data, as on a public share link', () => {
		render(
			<TaskDocumentFileLinks documentId="plan">
				<div className="ProseMirror">
					<a href="mocks/page.html" target="_blank">
						mockup
					</a>
					<a href="https://example.com" target="_blank">
						docs
					</a>
				</div>
			</TaskDocumentFileLinks>,
		)
		expect(clickLeftToBrowser(screen.getByRole('link', { name: 'mockup' }))).toBe(false)
		expect(clickLeftToBrowser(screen.getByRole('link', { name: 'docs' }))).toBe(true)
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

describe('images on a public share link', () => {
	function SharedImage({ src }: { src: string }) {
		const Image = useTaskDocumentImageRenderer('plan')
		return Image ? <Image src={src} alt="" /> : null
	}

	it('says a file of the task is not shared instead of loading a path that leads nowhere', () => {
		const { container } = render(<SharedImage src="screenshots/a.png" />)
		const chip = screen.getByTestId('unshown-image-chip')
		expect(chip).toHaveTextContent('a.png')
		expect(chip).toHaveAttribute('title', "screenshots/a.png isn't shared. Only this artifact is.")
		expect(container.querySelector('img')).toBeNull()
	})

	it('loads a web address as written', () => {
		const { container } = render(<SharedImage src="https://example.com/x.png" />)
		expect(container.querySelector('img')).toHaveAttribute('src', 'https://example.com/x.png')
	})
})
