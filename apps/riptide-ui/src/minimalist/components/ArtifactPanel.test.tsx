import type { Task } from '@humanlayer/db/tables/tasks'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'

import { ArtifactView } from './ArtifactPanel'

const { downloadUrl, showToast } = vi.hoisted(() => ({
	downloadUrl: vi.fn(async () => ({ downloadUrl: 'https://files.test/report' })),
	showToast: vi.fn(),
}))
vi.mock('@/orpc/client', () => ({ useRiptideApi: () => ({ client: { uploads: { downloadUrl } } }) }))
vi.mock('@/minimalist/lib/ui-state', () => ({ useUi: () => ({ showToast }) }))

const pdf = {
	id: 'pdf',
	file_name: 'uploads/01a0e64c-38c5-7bbd-9112-15b5e0f40b1f-report.pdf',
	storage_type: 's3',
} as TaskArtifact
const saved: string[] = []

beforeEach(() => {
	saved.length = 0
	vi.clearAllMocks()
	vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
		saved.push(this.download)
	})
	URL.createObjectURL = () => 'blob:report'
	URL.revokeObjectURL = () => undefined
	render(<ArtifactView task={{ id: 'task' } as Task} artifact={pdf} sessionId={null} />)
})
afterEach(() => {
	cleanup()
	vi.unstubAllGlobals()
	vi.restoreAllMocks()
})

describe('a file with no preview', () => {
	it('downloads under its original name', async () => {
		vi.stubGlobal('fetch', async () => new Response('bytes'))
		fireEvent.click(screen.getByRole('button', { name: 'Download' }))
		await waitFor(() => expect(saved).toEqual(['report.pdf']))
		// The toast on failure says what failed, so the app's generic error toast stays quiet.
		expect(downloadUrl).toHaveBeenCalledWith({ artifactId: 'pdf' }, { context: { silent: true } })
		expect(showToast).not.toHaveBeenCalled()
	})

	it('says so when the file cannot be fetched', async () => {
		vi.stubGlobal('fetch', async () => new Response(null, { status: 403 }))
		fireEvent.click(screen.getByRole('button', { name: 'Download' }))
		await waitFor(() =>
			expect(showToast).toHaveBeenCalledWith(
				'Could not download report.pdf. Check your connection and try again.',
			),
		)
		expect(saved).toEqual([])
		expect(screen.getByRole('button', { name: 'Download' })).toBeEnabled()
	})
})
