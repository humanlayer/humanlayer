import { Html } from '@effect/ui/html'
import { Tabs, TabsRoot } from '@humanlayer/ui/components/tabs.ui'
import { Schema } from 'effect'

import { TaskDiffVisibilityStoreProvider } from '@/components/diffs/TaskDiffScope.ui'
import { createTaskDiffVisibilityStore } from '@/hooks/stores/taskDiffVisibilityStore'

import { DiffFullscreenReview } from '../DiffFullscreenReview.ui'
import { SessionDiffSidebarTabs } from '../SessionDiffSidebarTabs.ui'
import { baseModel, MODELS, TASK_ID } from './task-diff-review-workspace.pair.ui'

export const SIDEBAR_MODEL = baseModel({ activePlacement: 'sidebar' })
export const SESSION_ID = 'session-1'

const STORE = createTaskDiffVisibilityStore(TASK_ID)

export const SidebarTab = Schema.Literals(['changes', 'diffs'])
export type SidebarTab = typeof SidebarTab.Type

// The fullscreen review as the page draws it: inside the task's visibility store provider.
export const DiffFullscreenReviewDemo = Html.component({
	name: 'DiffFullscreenReviewDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		TaskDiffVisibilityStoreProvider(h, {
			props: { taskId: TASK_ID },
			view: () => DiffFullscreenReview(h, { props: { model: MODELS.fullscreen } }),
		}),
})

// The Changes and Diffs tab bodies in the owner's tabs, as the session sidebar draws them.
export const SessionDiffSidebarTabsDemo = Html.component({
	name: 'SessionDiffSidebarTabsDemo',
	props: Schema.Struct({ tab: SidebarTab }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		Tabs(h, {
			props: { value: h.props.tab, tabs: [{ value: 'changes' }, { value: 'diffs' }] },
			onEmit: { Selected: () => undefined },
			view: (tabs) =>
				TabsRoot(h, tabs, { class: 'min-h-0 flex-1 gap-0' }).children(
					SessionDiffSidebarTabs(h, tabs, {
						activeTab: h.props.tab,
						model: SIDEBAR_MODEL,
						sessionId: SESSION_ID,
						visibilityStore: STORE,
						onOpenPlacement: () => undefined,
						onReviewClose: () => undefined,
					}),
				),
		}),
})
