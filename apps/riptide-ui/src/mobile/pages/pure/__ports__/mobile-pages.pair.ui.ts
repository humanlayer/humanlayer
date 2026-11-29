import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { MobileTaskDetailPage } from '../MobileTaskDetailPage.ui'
import { MobileTasksListPage } from '../MobileTasksListPage.ui'
import { SESSIONS, TASKS } from './mobile-pages.pair.config'

const DemoMessage = UiSchema.TaggedEnum({ Interacted: {} })

export const MobileTaskDetailPagePairDemo = Html.component({
	name: 'MobileTaskDetailPagePairDemo',
	props: Schema.Struct({ name: Schema.Literals(['empty', 'sessions', 'details']) }),
	model: Schema.Struct({}),
	message: DemoMessage,
}).make({
	init: () => ({}),
	update: { Interacted: ($) => $.model },
	view: (h) => {
		const interacted = () => DemoMessage.Interacted()
		const name = h.props.name
		return MobileTaskDetailPage(h, {
			taskId: 'task-1',
			taskName: 'Fix authentication bug',
			headerDetails:
				name === 'details'
					? [
							{ label: 'Host', value: 'dex-macbook (a1b2c3)' },
							{ label: 'Directory', value: '/Users/dex/workspaces/syncopate', mono: true },
						]
					: undefined,
			sessions: name === 'empty' ? [] : SESSIONS,
			workspaceSetup:
				name === 'details' ? { state: 'running', stage: 'worktree', hostName: 'dex-macbook' } : undefined,
			onBack: DemoMessage.Interacted(),
			onSessionClick: interacted,
			onNewSession: DemoMessage.Interacted(),
			artifactTrigger:
				name === 'details'
					? [h.button.attr('type', 'button').class('size-11 text-xs').children('Docs')]
					: undefined,
		})
	},
})

export const MobileTasksListPagePairDemo = Html.component({
	name: 'MobileTasksListPagePairDemo',
	props: Schema.Struct({ name: Schema.Literals(['myTasks', 'myTasksEmpty', 'sharedEmpty', 'shared']) }),
	model: Schema.Struct({ activeTab: Schema.Literals(['my-tasks', 'shared-tasks']) }),
	message: UiSchema.TaggedEnum({
		ChangedTab: { tab: Schema.Literals(['my-tasks', 'shared-tasks']) },
		Interacted: {},
	}),
}).make({
	init: ({ props }) => ({
		activeTab:
			props.name === 'sharedEmpty' || props.name === 'shared' ? ('shared-tasks' as const) : ('my-tasks' as const),
	}),
	update: {
		ChangedTab: ($, { tab }) => $.evolve({ activeTab: tab }),
		Interacted: ($) => $.model,
	},
	view: (h, model) => {
		const name = h.props.name
		return MobileTasksListPage(h, {
			myTasks: name === 'myTasksEmpty' ? [] : TASKS,
			sharedTasks: name === 'shared' ? TASKS : [],
			activeTab: model.activeTab,
			onTabChange: (tab) => ({ _tag: 'ChangedTab' as const, tab }),
			onTaskClick: () => ({ _tag: 'Interacted' as const }),
			onNewTask: { _tag: 'Interacted' as const },
		})
	},
})
