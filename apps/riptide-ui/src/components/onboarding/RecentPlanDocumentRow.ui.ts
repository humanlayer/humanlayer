import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema } from 'effect'

import type { RecentPlanDocument } from '@/hooks/live-queries/useRecentPlanDocuments.ui'
import { openSharingDialog } from '@/hooks/useArtifactSharingDialog.ui'
import { documentTypeLabel } from '@/utils/artifact-document-type'

export const RecentPlanDocumentRowProps = Schema.Struct({ document: opaque<RecentPlanDocument>() })

const RecentPlanDocumentRowMessage = UiSchema.TaggedEnum({ ClickedShareArtifact: {} })

const OpenArtifactSharingDialog = Command.make(
	'app/onboarding/OpenArtifactSharingDialog',
	{ args: { artifactId: Schema.String } },
	({ artifactId }) => openSharingDialog({ artifactId, source: 'onboarding' }).pipe(Effect.as(Component.noop)),
)

const documentTitle = (fileName: string): string =>
	fileName
		.replace(/\.md$/i, '')
		.replace(/^\d+[-_]/, '')
		.replaceAll(/[-_]+/g, ' ')

// One recent plan document with its share button. Call: `RecentPlanDocumentRow(h, { key: document.id, props: { document } })`.
export const RecentPlanDocumentRow = Html.component({
	name: 'RecentPlanDocumentRow',
	props: RecentPlanDocumentRowProps,
	model: Schema.Struct({}),
	message: RecentPlanDocumentRowMessage,
}).make({
	init: () => ({}),
	update: {
		ClickedShareArtifact: ($) => $.run(OpenArtifactSharingDialog.make({ artifactId: $.props.document.id })),
	},
	view: (h) => {
		const { document } = h.props
		return h.div
			.class('grid gap-3 border-t py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center')
			.children(
				h.div
					.class('min-w-0')
					.children(
						h.div
							.class('truncate text-sm font-medium text-foreground')
							.children(documentTitle(document.fileName)),
						h.div
							.class('mt-1 truncate text-[11px] uppercase tracking-wide text-muted-foreground')
							.children(
								documentTypeLabel(document.documentType),
								document.taskName ? ` · ${document.taskName}` : '',
							),
					),
				h.div
					.class('flex flex-wrap gap-2')
					.children(
						Button(h, { size: 'sm', variant: 'outline' })
							.on('click', RecentPlanDocumentRowMessage.ClickedShareArtifact())
							.children('Share artifact'),
					),
			)
	},
})
