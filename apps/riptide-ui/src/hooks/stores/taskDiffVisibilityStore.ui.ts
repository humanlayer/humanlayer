import type { DiffFileSort } from '@humanlayer/ui/components/diff-review/diff-file-sort-toggle.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import type { Stream } from 'effect'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'
import { createStore, type StoreApi } from 'zustand/vanilla'

export interface TaskDiffVisibilityState {
	hideReviewed: boolean
	fileSort: DiffFileSort
	/**
	 * The recency order taken when the review opened or when the reader chose that order.
	 * Held per task so every diff surface reads one order, and so a file the agent writes
	 * to again does not jump while the reader is in it. Files added since are not listed
	 * and lead the review.
	 */
	fileOrderIds: readonly string[]
	revealedFileId: string | null
	dismissedDeepLinkFileId: string | null
	setHideReviewed: (hideReviewed: boolean) => void
	setFileSort: (fileSort: DiffFileSort) => void
	setFileOrder: (fileOrderIds: readonly string[]) => void
	revealFile: (fileId: string) => void
	clearReveal: () => void
	dismissDeepLink: (fileId: string | null) => void
}

export type TaskDiffVisibilityStore = StoreApi<TaskDiffVisibilityState>

const noopStorage: StateStorage = {
	getItem: () => null,
	setItem: () => {},
	removeItem: () => {},
}

export function createTaskDiffVisibilityStore(
	taskId: string,
	storage: StateStorage = typeof window === 'undefined' ? noopStorage : window.sessionStorage,
): TaskDiffVisibilityStore {
	return createStore<TaskDiffVisibilityState>()(
		persist(
			(set) => ({
				hideReviewed: false,
				fileSort: 'path',
				fileOrderIds: [],
				revealedFileId: null,
				dismissedDeepLinkFileId: null,
				setHideReviewed: (hideReviewed) => set({ hideReviewed, revealedFileId: null }),
				// Choosing an order re-reads it from the files as they stand now.
				setFileSort: (fileSort) => set({ fileSort, fileOrderIds: [] }),
				setFileOrder: (fileOrderIds) => set({ fileOrderIds }),
				revealFile: (revealedFileId) => set({ revealedFileId }),
				clearReveal: () => set({ revealedFileId: null }),
				dismissDeepLink: (dismissedDeepLinkFileId) => set({ dismissedDeepLinkFileId }),
			}),
			{
				name: `riptide-task-diff-visibility:${taskId}`,
				storage: createJSONStorage(() => storage),
				partialize: ({ hideReviewed, fileSort }) => ({ hideReviewed, fileSort }) as TaskDiffVisibilityState,
			},
		),
	)
}

// The store `TaskDiffVisibilityStoreProvider` creates (`createTaskDiffVisibilityStore(taskId)`) is passed in as a prop with this Schema.
export const TaskDiffVisibilityStoreSchema = opaque<TaskDiffVisibilityStore>()

// `useTaskDiffVisibilityStore(selector)`: pipe into a Subscription. Select a primitive or a value the store keeps by reference. Actions: `store.getState().revealFile(...)` in a Command.
export const taskDiffVisibilityStream = <A>(
	store: TaskDiffVisibilityStore,
	select: (state: TaskDiffVisibilityState) => A,
): Stream.Stream<A> => zustandStream(store, select)
