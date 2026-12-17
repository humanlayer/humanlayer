import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useFileUpload } from './useFileUpload'

const cloud = vi.hoisted(() => ({ signed: {} as Record<string, unknown>, calls: [] as Array<[string, unknown]> }))
vi.mock('@/orpc/client', () => ({
	useRiptideApi: () => ({
		client: {
			uploads: {
				getPresignedUrl: async (input: unknown) => {
					cloud.calls.push(['getPresignedUrl', input])
					return { uploadUrl: 'https://files.test/put', ...cloud.signed }
				},
				create: async (input: unknown) => void cloud.calls.push(['create', input]),
			},
		},
	}),
}))
vi.mock('@/hooks/live-queries/useTaskArtifacts', () => ({ useTaskArtifacts: () => [] }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const contentHash = '6105d6cc76af400325e94d588ce511be5bfdbb73b437dc51eca43917d7a43e3d' // "image"
const upload = async () => {
	const onUploaded = vi.fn()
	const { result } = renderHook(() => useFileUpload({ taskId: 'task', taskSlug: 'slug', onUploaded }))
	const file = new File(['image'], 'shot.png', { type: 'image/png' })
	file.arrayBuffer = async () => new TextEncoder().encode('image').buffer // jsdom has none
	act(() => result.current.uploadFiles([file]))
	await waitFor(() => expect(onUploaded).toHaveBeenCalled())
	return cloud.calls
}

beforeEach(() => {
	cloud.calls = []
	cloud.signed = {}
	vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
		cloud.calls.push(['PUT', init.headers])
		return new Response()
	})
})
afterEach(() => vi.unstubAllGlobals())

describe('uploading an image', () => {
	const file = { taskId: 'task', fileName: 'shot.png', contentType: 'image/png' }

	it('sends its hash first, so the server can keep what it replaces', async () => {
		cloud.signed = { headers: { 'x-amz-checksum-sha256': 'signed' }, storedBy: 'contentHash' }
		expect(await upload()).toEqual([
			['getPresignedUrl', { ...file, contentHash }],
			['PUT', { 'Content-Type': 'image/png', 'x-amz-checksum-sha256': 'signed' }],
			['create', { ...file, contentHash, fileSizeBytes: 5, storedBy: 'contentHash' }],
		])
	})

	it('still works with a server from before that', async () => {
		expect((await upload()).slice(1)).toEqual([
			['PUT', { 'Content-Type': 'image/png' }],
			['create', { ...file, contentHash, fileSizeBytes: 5, storedBy: undefined }],
		])
	})
})
