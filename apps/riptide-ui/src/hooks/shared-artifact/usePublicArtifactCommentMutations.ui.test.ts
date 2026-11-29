import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { beforeEach, expect, it, vi } from 'vitest'

import { ApiBridge } from '@/effect-ui/bridge-keys'
import type { readApi } from '@/effect-ui/query.ui'

import { createPublicArtifactCommentMutations } from './usePublicArtifactCommentMutations.ui'

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }))

const guest = { anonymousAuthorId: 'anon-1', guestName: 'Guest' }

const stageClient = (createComment: () => Promise<{ commentId: string; transactionId: string }>) => {
	const api = { client: { public: { artifacts: { createComment, undoComment: vi.fn() } } } }
	// SAFETY: the port reads only `client.public.artifacts`, which the stand-in has.
	stageBridge(ApiBridge, api as unknown as ReturnType<typeof readApi>)
}

beforeEach(() => {
	vi.clearAllMocks()
})

it('shows the optimistic row while the reply is written, then removes it', async () => {
	let finish: (value: { commentId: string; transactionId: string }) => void = () => {}
	stageClient(
		() =>
			new Promise((resolve) => {
				finish = resolve
			}),
	)
	const awaitTxId = vi.fn(() => Promise.resolve())
	const rememberGuestIdentity = vi.fn()
	const mutations = createPublicArtifactCommentMutations(() => ({
		artifactId: 'artifact-1',
		shareKey: 'key',
		commentsCollection: { utils: { awaitTxId } },
		requireGuestIdentity: () => Promise.resolve(guest),
		rememberGuestIdentity,
	}))
	const changed = vi.fn()
	mutations.subscribe(changed)

	const writing = mutations.persistence.createReply({
		id: 'reply-1',
		artifactId: 'artifact-1',
		rootCommentId: 'root-1',
		contentText: 'hello',
	})
	await vi.waitFor(() => expect(mutations.optimisticRows()).toHaveLength(1))
	expect(mutations.optimisticRows()[0]).toMatchObject({
		id: 'reply-1',
		artifact_id: 'artifact-1',
		reply_to_comment_id: 'root-1',
		content_text: 'hello',
		anonymous_guest_name: 'Guest',
	})

	finish({ commentId: 'reply-1', transactionId: '7' })
	await writing
	expect(awaitTxId).toHaveBeenCalledWith(7, 10_000)
	expect(rememberGuestIdentity).toHaveBeenCalledWith(guest)
	expect(mutations.optimisticRows()).toHaveLength(0)
	expect(changed).toHaveBeenCalledTimes(2)
})

it('removes the optimistic row when the write fails', async () => {
	stageClient(() => Promise.reject(new Error('offline')))
	const mutations = createPublicArtifactCommentMutations(() => ({
		artifactId: 'artifact-1',
		shareKey: 'key',
		commentsCollection: { utils: { awaitTxId: vi.fn() } },
		requireGuestIdentity: () => Promise.resolve(guest),
		rememberGuestIdentity: vi.fn(),
	}))
	await expect(
		mutations.persistence.createReply({
			id: 'r',
			artifactId: 'artifact-1',
			rootCommentId: 'root',
			contentText: 'x',
		}),
	).rejects.toThrow('offline')
	expect(mutations.optimisticRows()).toHaveLength(0)
})
