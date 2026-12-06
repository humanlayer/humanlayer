import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { TaskArtifactReference } from '@/lib/task-artifact-path'

import { Prose } from './Prose'

vi.mock('@/hooks/useTaskArtifactUrl', () => ({
	useTaskArtifactUrl: ({ fileName, taskSlug, taskId }: TaskArtifactReference) => ({
		artifact: { id: `artifact-${fileName}`, task_id: 'task-1', last_updated_at: null },
		url: `https://s3.test/${taskSlug ?? taskId ?? 'route-task'}/${encodeURIComponent(fileName)}`,
		error: null,
		isLoading: false,
	}),
}))
vi.mock('@/components/providers/SyncProvider', () => ({ useSync: () => ({}) }))
vi.mock('@tanstack/react-router', async (original) => ({
	...(await original<typeof import('@tanstack/react-router')>()),
	useNavigate: () => navigate,
}))
vi.mock('@/minimalist/lib/thread-panel', () => ({ useOpenInTask: () => openInTask, relink: () => ({}) }))

const navigate = vi.fn()
const openInTask = vi.fn()

const HOST_NOTE = "This image is on the host, so it can't be shown here. Ask the agent to save it as a task artifact."

describe('Prose images', () => {
	it.each([
		['/home/me/repo/.humanlayer/tasks/slug/logo.png', 'slug'],
		['.humanlayer/tasks/slug/logo.png', 'slug'],
		['~/.humanlayer/riptide/artifacts/task-1/logo.png', 'task-1'],
		['file:///home/me/repo/.humanlayer/tasks/slug/logo.png', 'slug'],
	])('shows an image the agent saved in the task at %j from its artifact URL', (path, task) => {
		render(<Prose text={`Here it is:\n\n![the logo](${path})`} />)

		expect(screen.getByRole('img', { name: 'the logo' })).toHaveAttribute('src', `https://s3.test/${task}/logo.png`)
	})

	it('finds a task image whose path is URL-encoded', () => {
		render(<Prose text="![concept](.humanlayer/tasks/slug/logo%20concept.png)" />)

		expect(screen.getByRole('img', { name: 'concept' })).toHaveAttribute(
			'src',
			'https://s3.test/slug/logo%20concept.png',
		)
	})

	it.each(['/tmp/logos/spark.png', './logos/spark.png', '~/logos/spark.png', 'file:///tmp/logos/spark.png'])(
		'says an image at %j is on the host instead of showing a broken image',
		(path) => {
			render(<Prose text={`Here it is:\n\n![spark](${path})`} />)

			expect(screen.queryByRole('img')).toBeNull()
			expect(screen.getByText('Here it is:').tagName).toBe('P')
			expect(screen.getByText('spark.png')).toHaveAttribute('title', path)
			expect(screen.getByText(/This image is on the host/)).toBeInTheDocument()
		},
	)

	it("shows the agent's description of a host image above the note", () => {
		const { container } = render(<Prose text="![Six logo concepts](/tmp/logos/sheet.png)" />)

		expect(getComputedStyle(screen.getByText('Six logo concepts')).display).toBe('block')
		expect(container.textContent).toBe(`sheet.pngSix logo concepts${HOST_NOTE}`)
	})

	it('adds no line for a host image without a description', () => {
		const { container } = render(<Prose text="![](/tmp/logos/sheet.png)" />)

		expect(container.textContent).toBe(`sheet.png${HOST_NOTE}`)
	})

	it('shows every image of a paragraph, outside any <p>', () => {
		const logos = [1, 2, 3, 4, 5, 6].map((n) => `![logo ${n}](.humanlayer/tasks/slug/logo-${n}.png)`)
		render(<Prose text={`Six concepts:\n${logos.join('\n')}\nPick one.`} />)

		const images = screen.getAllByRole('img')
		expect(images.map((image) => image.getAttribute('src'))).toEqual(
			[1, 2, 3, 4, 5, 6].map((n) => `https://s3.test/slug/logo-${n}.png`),
		)
		expect(images.map((image) => image.closest('p'))).toEqual(images.map(() => null))
		expect(screen.getByText(/Six concepts:/)).toBeInTheDocument()
		expect(screen.getByText(/Pick one\./)).toBeInTheDocument()
	})

	it('keeps a linked file image outside any <p>', () => {
		render(<Prose text="See [![spark](/tmp/spark.png)](https://example.test) for details." />)

		expect(screen.getByRole('link')).toHaveAttribute('href', 'https://example.test/')
		expect(screen.getByText('spark.png').closest('p')).toBeNull()
	})

	it('leaves web images alone', () => {
		render(<Prose text="![badge](https://example.test/badge.png)" />)

		expect(screen.getByRole('img', { name: 'badge' })).toHaveAttribute('src', 'https://example.test/badge.png')
		expect(screen.queryByText(/on the host/)).toBeNull()
	})
})

describe('Prose task image inside a link', () => {
	const image = '![logo](.humanlayer/tasks/t/logo.png)'

	beforeEach(() => {
		navigate.mockClear()
		openInTask.mockClear()
	})

	it('opens the file from its name without following a web link', () => {
		render(<Prose text={`[${image}](https://example.test/outer)`} />)

		const followed = fireEvent.click(screen.getByRole('button', { name: 'logo.png' }))

		expect(followed).toBe(false)
		expect(openInTask).toHaveBeenCalledWith('task-1', { artifactId: 'artifact-logo.png' })
	})

	it('opens the file from its name and icon without following an app link', () => {
		render(<Prose text={`[${image}](${window.location.origin}/tasks/abc)`} />)

		fireEvent.click(screen.getByRole('button', { name: 'logo.png' }))
		const opened = fireEvent.click(screen.getByTitle('Open in a new tab'))

		expect(opened).toBe(true)
		expect(openInTask).toHaveBeenCalledTimes(1)
		expect(navigate).not.toHaveBeenCalled()
	})

	it('follows the app link from the image', () => {
		render(<Prose text={`[${image}](${window.location.origin}/tasks/abc)`} />)

		fireEvent.click(screen.getByRole('img', { name: 'logo' }))

		expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ href: '/tasks/abc' }))
		expect(openInTask).not.toHaveBeenCalled()
	})
})
