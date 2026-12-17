import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

import type { TaskArtifactReference } from '@/lib/task-artifact-path'

import { syncedSharedFolder } from '../../test/helpers/synced-rows'
import { useTaskArtifactUrl } from './useTaskArtifactUrl'

const app = vi.hoisted(() => ({ collections: undefined as unknown }))
vi.mock('@/components/providers/SyncProvider', () => ({ useSync: () => app.collections }))
vi.mock('@/hooks/use-browser-auth', () => ({ useBrowserAuth: () => ({ user: { id: 'user' } }) }))
vi.mock('@/hooks/useTaskIdFromRouteParams', () => ({ useTaskIdFromRouteParams: () => 'checkout' }))
vi.mock('@/orpc/client', () => ({ useRiptideApi: () => ({ queryClient: {} }) }))
vi.mock('@/hooks/live-queries/artifact-download-url-query', () => ({ artifactDownloadUrlQueryOptions: () => ({}) }))
vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({ isLoading: false, error: null }) }))

let cloud: ReturnType<typeof syncedSharedFolder>
beforeEach(() => {
	cloud = syncedSharedFolder()
	app.collections = cloud.collections
})
const look = (reference: TaskArtifactReference) => renderHook(() => useTaskArtifactUrl(reference)).result

test.each([
	{ from: 'a plain path', reference: { fileName: 'design-tokens/img/logo.png' } },
	{ from: 'a task directory', reference: { taskSlug: 'checkout-slug', fileName: 'design-tokens/img/logo.png' } },
	{ from: 'a storage directory', reference: { taskId: 'checkout', fileName: 'design-tokens/img/logo.png' } },
	{ from: 'a name it had before', reference: { fileName: 'design-tokens/mark.png' } },
])('a path in a shared folder finds the source artifact, from $from', async ({ reference }) => {
	const found = look(reference)
	await waitFor(() => expect(found.current.artifact).toMatchObject({ id: 'logo', task_id: 'design' }))
	expect(found.current.artifact?.file_name).toBe('tokens/img/logo.png')
})

test('finds nothing in a shared folder without access to the source task', async () => {
	const found = look({ fileName: 'design-tokens/img/logo.png' })
	await waitFor(() => expect(found.current.artifact?.id).toBe('logo'))
	act(() => cloud.organizationAcls.remove('acl'))
	await waitFor(() => expect(found.current.artifact).toBeUndefined())
})

test("finds the task's own artifact", async () => {
	const found = look({ fileName: 'plan.md' })
	await waitFor(() => expect(found.current.artifact?.id).toBe('plan'))
})
