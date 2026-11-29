import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { HardDriveDownload } from 'lucide'

export const DaemonTooOldNotice = <Msg>(
	h: Html.H<Msg>,
	input: { readonly hostName: string | null; readonly onOpenDaemonSettings: NoInfer<Msg> },
) =>
	h.div
		.class('p-2')
		.attr('data-testid', 'github-daemon-too-old')
		.children(
			h.div.class('rounded-lg border border-dashed border-muted-foreground/25 px-4 py-3').children(
				h.div.class('flex items-start gap-3').children(
					h.div.class('mt-0.5 rounded-md bg-muted p-2').children(
						Icon(h, 'HardDriveDownload', HardDriveDownload, {
							class: 'size-4 text-muted-foreground',
						}),
					),
					h.div
						.class('flex-1 space-y-2')
						.children(
							h.p
								.class('text-sm font-medium')
								.children(
									`Update the daemon on ${input.hostName ?? 'this host'} and restart it to see pull requests`,
								),
							Button(h, { size: 'xs', variant: 'outline' })
								.on('click', input.onOpenDaemonSettings)
								.children('Open host settings'),
						),
				),
			),
		)
