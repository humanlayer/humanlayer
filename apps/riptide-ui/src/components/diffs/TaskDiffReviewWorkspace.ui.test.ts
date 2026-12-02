import { Html, HtmlServer } from '@effect/ui/html'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Schema } from 'effect'
import { beforeEach, describe, expect, test } from 'vitest'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import type { TaskDiffDeepLinkTarget } from '@/hooks/diffs/useTaskDiffDeepLinkTarget'
import type { TaskDiffReviewModel } from '@/hooks/diffs/useTaskDiffReviewModel.ui'
import { createTaskDiffVisibilityStore } from '@/hooks/stores/taskDiffVisibilityStore.ui'

import { readStoredLayout, requestedFileIdOf, TaskDiffReviewWorkspace } from './TaskDiffReviewWorkspace.ui'

const baseModel = (overrides: Partial<TaskDiffReviewModel>): TaskDiffReviewModel => ({
	taskId: 'a1b2c3d4-0000-4000-8000-000000000002',
	organizationId: 'org-1',
	resourceOwnerUserId: 'user-1',
	files: { rows: [], status: 'unavailable', error: null },
	versions: {
		protocol: 'update-required',
		baselines: new Map(),
		versions: new Map(),
		status: 'loading',
		error: null,
	},
	comparisons: [],
	comparison: 'since-task-start',
	setComparison: () => {},
	omittedFileIds: new Set<string>(),
	comments: {
		threads: [],
		annotationsByFile: new Map(),
		fileSections: new Map(),
		missingFiles: [],
		openRootCountByFile: new Map<string, number>(),
		openRootCount: 0,
	},
	commentsLoading: false,
	mode: 'diff',
	activePresentation: null,
	activePlacement: null,
	preferredPlacement: 'sidebar',
	canOpenPrimary: false,
	selectedFileId: null,
	reviewedIds: new Set<string>(),
	collapsedIds: new Set<string>(),
	reviewedLines: 0,
	totalLines: 0,
	reviewActions: {
		markAllReviewed: () => {},
		markAllUnreviewed: () => {},
		collapseAll: () => {},
		expandAll: () => {},
		resetReview: () => {},
	},
	selectFile: () => {},
	openFile: () => 'sidebar',
	openIn: () => {},
	openSidebar: () => {},
	openFullscreen: () => {},
	closeFullscreen: () => {},
	closePrimary: () => {},
	closeSidebar: () => {},
	setPreferredPlacement: () => {},
	setReviewed: () => {},
	setCollapsed: () => {},
	deepLinkTarget: null,
	...overrides,
})

const Demo = (model: TaskDiffReviewModel, showFileTree: boolean) =>
	Html.component({
		name: 'TaskDiffReviewWorkspaceDemo',
		model: Schema.Struct({}),
		message: Schema.Never,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			TaskDiffReviewWorkspace(h, {
				props: { model, visibilityStore: createTaskDiffVisibilityStore('task-1'), showFileTree },
				onEmit: { RequestedClose: () => undefined, RequestedToggleFullscreen: () => undefined },
			}),
	})

const render = async (model: TaskDiffReviewModel, showFileTree = false) =>
	(await Effect.runPromise(HtmlServer.renderToHtml(Demo(model, showFileTree), {}))).html

beforeEach(() => {
	window.localStorage.clear()
	// SAFETY: the workspace reads only `user` of the auth value.
	stageBridge(AuthBridge, { user: { id: 'user-1' } } as unknown as Parameters<
		typeof stageBridge<typeof AuthBridge>
	>[1])
})

describe('TaskDiffReviewWorkspace', () => {
	test('draws the review pane and the update notice for a daemon that writes patches', async () => {
		const html = await render(baseModel({}))
		expect(html).toContain('aria-label="Task diff review"')
		expect(html).toContain('Update HumanLayer to see these changes')
		expect(html).not.toContain('data-fullscreen-diff-pane')
	})

	test('draws a missing file as a status instead of the review', async () => {
		const target: TaskDiffDeepLinkTarget = {
			status: 'missing-file',
			fileId: 'f1',
			repoId: 'repo',
			path: 'src/a.ts',
			presentation: 'sidebar',
			requestedFileId: 'f1',
			requestedCommentId: null,
		}
		const html = await render(baseModel({ deepLinkTarget: target }))
		expect(html).toContain('Diff file unavailable')
		expect(html).toContain('repo/src/a.ts')
		expect(html).not.toContain('Task diff review')
	})

	test('draws the three fullscreen panes around the review when the tree shows', async () => {
		const html = await render(baseModel({ activePresentation: 'fullscreen' }), true)
		expect(html).toContain('aria-label="Changed files pane"')
		expect(html).toContain('aria-label="Diff editor pane"')
		expect(html).toContain('aria-label="Task diff review"')
	})
})

describe('requestedFileIdOf', () => {
	test('reads the file of a ready or missing target and the request of the others', () => {
		expect(requestedFileIdOf(null)).toBeNull()
		expect(
			requestedFileIdOf({
				status: 'ready',
				fileId: 'f1',
				rootCommentId: null,
				scrollTarget: null,
				presentation: 'sidebar',
				requestedFileId: null,
				requestedCommentId: null,
			}),
		).toBe('f1')
		expect(
			requestedFileIdOf({
				status: 'pending',
				presentation: 'sidebar',
				requestedFileId: 'f2',
				requestedCommentId: null,
			}),
		).toBe('f2')
	})
})

describe('readStoredLayout', () => {
	test('reads the layout the library stored, and nothing else', () => {
		expect(readStoredLayout()).toBeNull()
		window.localStorage.setItem('react-resizable-panels:diff-fullscreen-review', JSON.stringify({ a: 30, b: 70 }))
		expect(readStoredLayout()).toEqual({ a: 30, b: 70 })
		window.localStorage.setItem('react-resizable-panels:diff-fullscreen-review', JSON.stringify({ a: 'x' }))
		expect(readStoredLayout()).toBeNull()
		window.localStorage.setItem('react-resizable-panels:diff-fullscreen-review', 'not json')
		expect(readStoredLayout()).toBeNull()
	})
})
