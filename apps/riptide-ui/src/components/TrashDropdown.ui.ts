import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from '@humanlayer/ui/components/dropdown-menu.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { File, Trash2 } from 'lucide'

import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts.ui'

type DivElement<Msg> = Html.Element<Msg, never, Html.EventsOf<'div'>, HTMLDivElement, 'div'>

// The deleted-artifacts button and its menu. The menu popup is drawn in place before the trigger, so the trigger's
// parent element is passed in: `TrashDropdown(h, { parent: h.div.class('mt-2 flex items-center justify-end'), ... })`.
// Give `key` when more than one is drawn in a view. Draws nothing without artifacts.
export const TrashDropdown = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly artifacts: ReadonlyArray<TaskArtifact>
		readonly onArtifactClick: (artifactId: string) => Msg
		readonly parent: DivElement<Msg>
		readonly key?: string | undefined
	},
) => {
	if (input.artifacts.length === 0) {
		return h.text('')
	}

	return DropdownMenu(h, {
		key: input.key,
		props: {
			items: input.artifacts.map((artifact) => ({ value: artifact.id, label: artifact.file_name })),
			align: 'end',
		},
		onEmit: {
			RequestedOpen: () => undefined,
			RequestedClose: () => undefined,
			Picked: ({ value }) => input.onArtifactClick(value),
		},
		view: (menu) =>
			Tooltip(h, {
				key: input.key,
				props: {},
				view: (tooltip) =>
					input.parent.children(
						DropdownMenuContent(h, menu, {
							children: [
								DropdownMenuLabel(h).children('Deleted artifacts'),
								DropdownMenuSeparator(h, menu),
								...input.artifacts.map((artifact) =>
									DropdownMenuItem(h, menu, {
										value: artifact.id,
										children: [
											Icon(h, 'File', File, { class: 'h-3.5 w-3.5 mr-2' }),
											artifact.file_name,
										],
									}).key(artifact.id),
								),
							],
						}),
						TooltipTrigger(
							tooltip,
							DropdownMenuTrigger(menu, Button(h, { variant: 'ghost', size: 'icon', class: 'h-6 w-6' })),
						).children(
							Icon(h, 'Trash2', Trash2, { class: 'h-3.5 w-3.5 text-muted-foreground' }),
							h.span.class('sr-only').children('Deleted artifacts'),
							TooltipContent(h, tooltip, { children: ['Deleted Artifacts'] }),
						),
					),
			}),
	})
}
