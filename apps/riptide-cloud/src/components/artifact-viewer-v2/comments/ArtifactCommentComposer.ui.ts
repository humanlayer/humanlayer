import type { Html } from '@effect/ui/html'
import type { AnchorV2, BlockCommentSubmission } from '@humanlayer/ui/artifact-viewer-v2'
import { BlockCommentComposer } from '@humanlayer/ui/artifact-viewer-v2/compose/BlockCommentComposer.ui'

// Binds the controller's composer target (keyboard `c` on the focused block, a click on an uncommented block, or a precise
// range) to the shared composer; draws nothing while there is no target. Submission flows through the controller's
// optimistic action, which sends `anchorJson` without any legacy triplet fields.
//   ArtifactCommentComposer(h, { artifactId, composer, submitComment, currentUserDisplayName, currentUserAvatarUrl,
//     onCloseComposer: () => msg, onDismissTarget: () => msg, onSubmitVerdict: (kind) => msg })
export const ArtifactCommentComposer = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly artifactId: string
		readonly composer: { readonly anchor: AnchorV2; readonly rect: DOMRect } | null
		readonly submitComment: (submission: BlockCommentSubmission) => Promise<boolean>
		readonly currentUserDisplayName: string | undefined
		readonly currentUserAvatarUrl: string | undefined
		readonly onCloseComposer: () => Msg
		readonly onDismissTarget: () => Msg
		readonly onSubmitVerdict: (kind: 'deletion' | 'approval') => Msg
	},
) => {
	const { composer } = input
	if (!composer) {
		return undefined
	}
	return BlockCommentComposer(h, {
		props: {
			artifactId: input.artifactId,
			anchor: composer.anchor,
			blockRect: composer.rect,
			onSubmit: input.submitComment,
			currentUserDisplayName: input.currentUserDisplayName,
			currentUserAvatarUrl: input.currentUserAvatarUrl,
		},
		onEmit: {
			RequestedCloseComposer: () => input.onCloseComposer(),
			RequestedDismissTarget: () => input.onDismissTarget(),
			RequestedSubmitVerdict: ({ kind }) => input.onSubmitVerdict(kind),
		},
	})
}
