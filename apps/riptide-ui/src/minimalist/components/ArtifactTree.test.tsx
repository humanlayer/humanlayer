import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { ArtifactTree } from '@/minimalist/components/ArtifactTree'

const artifacts = ['plan.md', 'mocks/a.html'].map((file_name, index) => ({
	id: file_name,
	file_name,
	last_updated_at: BigInt(index),
}))
vi.mock('@/hooks/live-queries/useSharedFolders', () => ({ useSharedFolders: () => [] }))
vi.mock('@/minimalist/lib/data', () => ({ useTaskArtifacts: () => artifacts }))
vi.mock('@/minimalist/components/TaskNavMenus', () => ({
	ArtifactFolderMenu: () => null,
	ArtifactRowMenu: () => null,
}))
afterEach(() => {
	cleanup()
	localStorage.clear()
})

it('expands a collapsed folder again when its artifact is opened again', () => {
	const tree = (openId: string) => <ArtifactTree taskId="task" selectedId={openId} onOpen={() => {}} />
	const { rerender } = render(tree('mocks/a.html'))
	const folder = () => screen.getByRole('button', { name: /^mocks/ })

	fireEvent.click(folder())
	expect(folder()).toHaveAttribute('aria-expanded', 'false')
	rerender(tree('plan.md'))
	rerender(tree('mocks/a.html'))
	expect(folder()).toHaveAttribute('aria-expanded', 'true')
})
