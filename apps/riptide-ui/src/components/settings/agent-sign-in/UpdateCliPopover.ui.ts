import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Popover, PopoverContent, PopoverTrigger } from '@humanlayer/ui/components/popover.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { TriangleAlert } from 'lucide'

// The popup is a top-layer popover drawn before its trigger inside the trigger's parent, so the caller passes that
// parent: `UpdateCliPopover(h, { message, onOpenDaemonSettings: Msg, parent: h.div.class('ml-auto flex ...') })`
// returns the popover with the parent as its one node, and the parent's own children come before the trigger.
export const UpdateCliPopover = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly message: string
		readonly onOpenDaemonSettings: Msg
		readonly parent: ReturnType<Html.H<Msg>['div']['class']>
		readonly key?: string | undefined
	},
) =>
	Popover(h, {
		key: input.key,
		props: { align: 'end', sideOffset: 4 },
		onEmit: { ChangedOpen: () => undefined },
		view: (popover) =>
			input.parent.children(
				PopoverContent(h, popover, {
					class: 'w-72 space-y-3 text-sm',
					children: [
						h.p.children(input.message),
						Button(h, { type: 'button', variant: 'secondary', size: 'xs' })
							.on('click', input.onOpenDaemonSettings)
							.children('Open host settings'),
					],
				}),
				PopoverTrigger(
					popover,
					h.button
						.attr('type', 'button')
						.class(
							'flex items-center gap-1 bg-[var(--terminal-warning)]/10 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-[var(--terminal-warning)] hover:bg-[var(--terminal-warning)]/20',
						),
				).children(Icon(h, 'AlertTriangle', TriangleAlert, { class: 'size-3' }), ' Update CLI'),
			),
	})
