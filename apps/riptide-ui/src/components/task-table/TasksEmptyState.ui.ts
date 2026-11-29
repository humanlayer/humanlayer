import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { FolderKanban } from 'lucide'

// `TasksEmptyState(h, { onCreateTask: () => msg })`; the button is drawn only when `onCreateTask` is given.
export const TasksEmptyState = <Msg>(
	h: Html.H<Msg>,
	input: { readonly onCreateTask?: (() => NoInfer<Msg>) | undefined } = {},
) => {
	const { onCreateTask } = input
	return h.div.class('flex flex-col items-center justify-center h-full py-16 text-muted-foreground').children(
		Icon(h, 'FolderKanban', FolderKanban, { class: 'w-12 h-12 mb-4 opacity-50' }),
		h.p.class('text-lg font-medium mb-2').children('No tasks yet'),
		h.p.class('text-sm mb-4').children('Create a task to organize your sessions'),
		onCreateTask &&
			Button(h, { size: 'sm' })
				.on('click', () => onCreateTask())
				.children(
					'Create Task',
					h.kbd.class('ml-2 px-1.5 py-0.5 text-xs font-mono border rounded bg-muted').children('T'),
				),
	)
}
