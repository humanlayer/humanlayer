import type { Html } from '@effect/ui/html'
import { Card } from '@humanlayer/ui/components/card.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { FileText } from 'lucide'

// `ArtifactsEmptyState(h)`.
export const ArtifactsEmptyState = <Msg>(h: Html.H<Msg>) =>
	Card(h, { class: 'p-4 text-center' }).children(
		Icon(h, 'FileText', FileText, { class: 'h-12 w-12 mx-auto text-muted-foreground mb-4' }),
		h.h3.class('font-mono uppercase tracking-wider mb-2').children('No Artifacts'),
		h.p
			.class('text-sm text-muted-foreground max-w-sm mx-auto')
			.children('Artifacts will appear here when you create files in your HumanLayer sessions.'),
	)
