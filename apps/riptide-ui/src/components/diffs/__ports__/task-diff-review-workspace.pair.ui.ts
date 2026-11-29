import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import type { TaskDiffReviewModel } from '@/hooks/diffs/useTaskDiffReviewModel'
import { createTaskDiffVisibilityStore } from '@/hooks/stores/taskDiffVisibilityStore'

import { TaskDiffReviewWorkspace } from '../TaskDiffReviewWorkspace.ui'

export const TASK_ID = 'a1b2c3d4-0000-4000-8000-000000000002'

export const Scene = Schema.Literals(['update-required', 'missing-file', 'fullscreen'])
export type Scene = typeof Scene.Type

export const baseModel = (overrides: Partial<TaskDiffReviewModel>): TaskDiffReviewModel => ({
	taskId: TASK_ID,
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

// One model per scene, shared by the React workspace and its port, so both draw the same state.
export const MODELS: Record<Scene, TaskDiffReviewModel> = {
	'update-required': baseModel({}),
	'missing-file': baseModel({
		deepLinkTarget: {
			status: 'missing-file',
			presentation: 'sidebar',
			requestedFileId: 'f1',
			requestedCommentId: null,
			fileId: 'f1',
			repoId: 'humanlayer',
			path: 'src/missing.ts',
		},
	}),
	fullscreen: baseModel({ activePresentation: 'fullscreen' }),
}

export const SHOWS_FILE_TREE: Record<Scene, boolean> = {
	'update-required': false,
	'missing-file': false,
	fullscreen: true,
}

const STORE = createTaskDiffVisibilityStore(TASK_ID)

// The port as the story draws it: what the app's page passes in, with nothing of the page around it.
export const TaskDiffReviewWorkspaceDemo = Html.component({
	name: 'TaskDiffReviewWorkspaceDemo',
	props: Schema.Struct({ scene: Scene }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		TaskDiffReviewWorkspace(h, {
			props: {
				model: MODELS[h.props.scene],
				visibilityStore: STORE,
				isFullscreen: h.props.scene === 'fullscreen',
				showFileTree: SHOWS_FILE_TREE[h.props.scene],
			},
			onEmit: { RequestedClose: () => undefined, RequestedToggleFullscreen: () => undefined },
		}),
})
