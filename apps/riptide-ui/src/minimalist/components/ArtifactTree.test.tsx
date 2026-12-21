import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import { MinimalistPortalContext } from '@/minimalist/lib/portal'

import { ArtifactTree } from './ArtifactTree'

// jsdom has no modal dialogs; the menu only needs them to open.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
	this.open = true
}
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
	this.open = false
}

const { data, copy } = vi.hoisted(() => ({
	data: { files: [] as string[], directory: null as string | null },
	copy: vi.fn(),
}))
vi.mock('@/minimalist/lib/data', () => ({
	useTaskArtifacts: () =>
		data.files.map((file_name, index) => ({
			id: file_name,
			file_name,
			storage_type: 'postgres',
			last_updated_at: BigInt(100 - index),
		})),
	useTask: () => ({ task: { id: 'task', slug: 'fix-login' } }),
}))
// ArtifactDelete.test.tsx covers deleting, and ArtifactTree.shared.test.tsx shared folders.
vi.mock('@/hooks/live-queries/useSharedFolders', () => ({ useSharedFolders: () => [] }))
vi.mock('@/minimalist/lib/use-stop-sharing', () => ({ useStopSharing: () => vi.fn() }))
vi.mock('@/minimalist/lib/use-artifact-delete', () => ({ useArtifactDelete: () => ({ canEditTask: false }) }))
vi.mock('@/hooks/useLocalTaskArtifactDirectory', () => ({ useLocalTaskArtifactDirectory: () => data.directory }))
vi.mock('@/minimalist/lib/use-copy', () => ({ useCopy: () => copy }))

const onOpen = vi.fn<(artifact: TaskArtifact) => void>()
const tree = (selectedId?: string) => (
	<MinimalistPortalContext value={document.body}>
		<ArtifactTree taskId="task" selectedId={selectedId} onOpen={onOpen} />
	</MinimalistPortalContext>
)
const folder = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}, `) })
const rows = () => screen.getAllByRole('button').map((row) => row.querySelector('.t')?.textContent)

beforeEach(() => {
	localStorage.clear()
	vi.clearAllMocks()
	data.directory = null
	data.files = [
		'02-design.md',
		'task.md',
		'screenshots/list.png',
		'screenshots/detail.png',
		'experiments/query-cost/results.md',
		'uploads/report.pdf',
		'tmp/scratch.md',
	]
})
afterEach(cleanup)

describe('artifact folders', () => {
	it('shows documents, then collapsed folders with their counts, and never tmp', () => {
		render(tree())
		expect(rows()).toEqual(['02-design.md', 'task.md', 'experiments/query-cost', 'screenshots', 'uploads'])
		expect(folder('screenshots')).toHaveAttribute('aria-expanded', 'false')
		expect(folder('screenshots')).toHaveAccessibleName('screenshots, 2 artifacts')
	})

	it('opens on click, stays open after a reload and closes again', () => {
		const first = render(tree())
		fireEvent.click(folder('screenshots'))
		expect(screen.getByText('list.png')).toBeInTheDocument()
		first.unmount()
		render(tree())
		expect(folder('screenshots')).toHaveAttribute('aria-expanded', 'true')
		fireEvent.click(folder('screenshots'))
		expect(screen.queryByText('list.png')).toBeNull()
	})

	it('expands every folder above an artifact you open, and lets you collapse them while it is open', () => {
		data.files.push('screenshots/mobile/home.png')
		const view = render(tree())
		view.rerender(tree('screenshots/mobile/home.png'))
		expect(folder('mobile')).toHaveAttribute('aria-expanded', 'true')
		expect(screen.getByRole('button', { name: 'home.png' })).toHaveAttribute('aria-current', 'page')
		fireEvent.click(folder('screenshots'))
		view.rerender(tree('screenshots/mobile/home.png'))
		expect(folder('screenshots')).toHaveAttribute('aria-expanded', 'false')
		view.rerender(tree('screenshots/list.png'))
		expect(folder('screenshots')).toHaveAttribute('aria-expanded', 'true')
	})

	it('keeps a folder you collapsed collapsed when you close and reopen its parent', () => {
		data.files.push('screenshots/mobile/home.png')
		const view = render(tree())
		view.rerender(tree('screenshots/mobile/home.png'))
		fireEvent.click(folder('mobile'))
		expect(folder('mobile')).toHaveAttribute('aria-expanded', 'false')
		fireEvent.click(folder('screenshots'))
		fireEvent.click(folder('screenshots'))
		expect(folder('mobile')).toHaveAttribute('aria-expanded', 'false')
	})

	it('expands nothing for an open tmp artifact', () => {
		render(tree('tmp/scratch.md'))
		expect(rows()).toEqual(['02-design.md', 'task.md', 'experiments/query-cost', 'screenshots', 'uploads'])
	})

	it('stays open when a file joins the first folder of a shared row', () => {
		const view = render(tree())
		fireEvent.click(folder('experiments/query-cost'))
		data.files = [...data.files, 'experiments/notes.md']
		view.rerender(tree())
		expect(folder('experiments')).toHaveAttribute('aria-expanded', 'true')
		expect(screen.getByText('notes.md')).toBeInTheDocument()
	})

	it('opens the artifact you click', () => {
		render(tree())
		fireEvent.click(folder('uploads'))
		fireEvent.click(screen.getByRole('button', { name: 'report.pdf' }))
		expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ file_name: 'uploads/report.pdf' }))
	})

	it('says so when there is nothing to show', () => {
		data.files = ['tmp/scratch.md']
		render(tree())
		expect(screen.getByText('No artifacts yet')).toBeInTheDocument()
	})
})

describe('folder menu', () => {
	const copyPath = () => {
		fireEvent.contextMenu(folder('screenshots'))
		fireEvent.click(screen.getByText('Copy path'))
	}

	it('copies the full path on the computer that has the files, and leaves the folder as it was', () => {
		data.directory = '/repo/'
		render(tree())
		fireEvent.click(folder('screenshots'))
		copyPath()
		expect(copy.mock.lastCall?.[0]).toBe('/repo/.humanlayer/tasks/fix-login/screenshots')
		expect(folder('screenshots')).toHaveAttribute('aria-expanded', 'true')
	})

	it('copies the path from the working directory anywhere else', () => {
		render(tree())
		copyPath()
		expect(copy.mock.lastCall?.[0]).toBe('.humanlayer/tasks/fix-login/screenshots')
	})
})
