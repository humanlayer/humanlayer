import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import type { SessionLabel } from '@humanlayer/ui/components/session-label-badge.ui'
import { Tabs, TabsContent, TabsList, TabsRoot, TabsTrigger } from '@humanlayer/ui/components/tabs.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Plus, Users } from 'lucide'

import { MobileTaskRow, type TaskStatus } from '@/mobile/components/pure/MobileTaskRow.ui'
import { MobileAppLayout } from '@/mobile/layouts/MobileAppLayout.ui'

export type MobileTasksTab = 'my-tasks' | 'shared-tasks'

export interface MobileTasksListTask {
	taskId: string
	taskName: string
	label?: SessionLabel
	sessionCount: number
	status: TaskStatus
}

const TABS = [{ value: 'my-tasks' }, { value: 'shared-tasks' }]

const toTab = (value: string): MobileTasksTab => (value === 'shared-tasks' ? 'shared-tasks' : 'my-tasks')

// Mobile tasks list page: My Tasks / Shared Tasks tab toggle as the top bar + scrollable task rows for the active tab.
// Draw it as `MobileTasksListPage(h, { myTasks, sharedTasks, activeTab, onTabChange: (tab) => ChangedTab({ tab }), onTaskClick: (id) => ClickedTask({ id }), onNewTask })`.
export const MobileTasksListPage = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly myTasks: ReadonlyArray<MobileTasksListTask>
		readonly sharedTasks: ReadonlyArray<MobileTasksListTask>
		readonly activeTab: MobileTasksTab
		readonly onTabChange: (tab: MobileTasksTab) => Msg
		readonly onTaskClick: (taskId: string) => Msg
		readonly onNewTask?: Msg | undefined
	},
) => {
	const { myTasks, sharedTasks, activeTab, onTaskClick, onNewTask } = input

	const taskRows = (tasks: ReadonlyArray<MobileTasksListTask>) =>
		h.div.class('divide-y divide-border').children(
			tasks.map((task) =>
				MobileTaskRow(h, {
					taskName: task.taskName,
					label: task.label,
					sessionCount: task.sessionCount,
					status: task.status,
				})
					.key(task.taskId)
					.on('click', onTaskClick(task.taskId)),
			),
		)

	const newTaskButton = (class_?: string) =>
		onNewTask === undefined
			? undefined
			: Button(h, { size: 'sm', class: class_ })
					.on('click', onNewTask)
					.children(Icon(h, 'Plus', Plus, { class: 'h-4 w-4 mr-1' }), 'New Task')

	return MobileAppLayout(h, {
		slots: {
			children: [
				Tabs(h, {
					props: { value: activeTab, tabs: TABS },
					onEmit: { Selected: ({ value }) => input.onTabChange(toTab(value)) },
					view: (tabs) =>
						TabsRoot(h, tabs, { class: 'flex min-h-0 flex-1 flex-col gap-0' }).children(
							h.div
								.class('shrink-0 border-b border-border px-4 py-2')
								.children(
									TabsList(h, tabs, { class: 'grid h-10 w-full grid-cols-2' }).children(
										TabsTrigger(h, tabs, { value: 'my-tasks' }).children('My Tasks'),
										TabsTrigger(h, tabs, { value: 'shared-tasks' }).children('Shared Tasks'),
									),
								),
							TabsContent(h, tabs, {
								value: 'my-tasks',
								class: 'mt-0 min-h-0 flex-1 overflow-y-auto overscroll-contain',
							})?.children(
								myTasks.length === 0
									? h.div
											.class(
												'flex flex-col items-center justify-center h-full px-6 text-center gap-4',
											)
											.children(
												h.p.class('text-sm text-muted-foreground').children('No tasks yet.'),
												newTaskButton(),
											)
									: taskRows(myTasks),
							),
							TabsContent(h, tabs, {
								value: 'shared-tasks',
								class: 'mt-0 min-h-0 flex-1 overflow-y-auto overscroll-contain',
							})?.children(
								sharedTasks.length === 0
									? h.div
											.class(
												'flex flex-col items-center justify-center h-full px-6 text-center gap-2',
											)
											.children(
												Icon(h, 'Users', Users, {
													class: 'h-8 w-8 text-muted-foreground opacity-50',
												}),
												h.p.class('text-sm font-medium').children('No shared tasks'),
												h.p
													.class('text-sm text-muted-foreground')
													.children('Tasks shared by your teammates will appear here'),
											)
									: taskRows(sharedTasks),
							),
						),
				}),
				activeTab === 'my-tasks' &&
					myTasks.length > 0 &&
					onNewTask !== undefined &&
					h.div.class('shrink-0 px-4 py-3 border-t border-border').children(newTaskButton('w-full')),
			],
		},
	})
}
