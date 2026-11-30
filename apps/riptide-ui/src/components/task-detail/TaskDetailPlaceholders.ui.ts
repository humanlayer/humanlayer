import type { Html } from '@effect/ui/html'
import { Skeleton } from '@humanlayer/ui/components/skeleton.ui'

import { AppBreadcrumb } from '@/components/AppBreadcrumb.ui'
import { DetailPageNotFound } from '@/components/DetailPageStatus.ui'

const SESSION_ROW_SKELETON_KEYS = ['session-row-1', 'session-row-2', 'session-row-3', 'session-row-4']

// The task page while its task loads. Draw it as `TaskDetailLoading(h)`; it holds the breadcrumb component.
export const TaskDetailLoading = <Msg>(h: Html.H<Msg>) =>
	h.div.class('flex h-full min-h-0 flex-col pb-4').children(
		AppBreadcrumb(h, { props: {} }),
		h.div
			.attr('role', 'status')
			.attr('aria-label', 'Loading task')
			.class('flex min-h-0 flex-1 flex-col gap-3')
			.children(
				h.div
					.class('shrink-0 space-y-3 bg-foreground/6 p-4')
					.children(
						Skeleton(h, { class: 'h-5 w-2/5' }),
						Skeleton(h, { class: 'h-3 w-3/5' }),
						h.div
							.class('flex gap-2 pt-1')
							.children(Skeleton(h, { class: 'h-7 w-28' }), Skeleton(h, { class: 'h-7 w-24' })),
					),
				h.div.class('flex flex-col gap-2 px-4').children(
					...SESSION_ROW_SKELETON_KEYS.map((rowKey) =>
						h.div
							.key(rowKey)
							.class('grid grid-cols-[1fr_6rem_4rem] items-center gap-4 py-2')
							.children(
								Skeleton(h, { class: 'h-4' }),
								Skeleton(h, { class: 'h-4' }),
								Skeleton(h, { class: 'h-4' }),
							),
					),
					h.p.class('pt-2 text-center text-sm text-muted-foreground').children('Loading task…'),
				),
			),
	)

// The task page when the task does not exist. Draw it as `TaskDetailNotFound(h)`.
export const TaskDetailNotFound = <Msg>(h: Html.H<Msg>) =>
	DetailPageNotFound(h, {
		title: 'Task not found',
		description: 'It may have been deleted, or it may belong to a different organization.',
		backTo: { label: 'Back to tasks', path: '/sessions?tab=tasks' },
	})
