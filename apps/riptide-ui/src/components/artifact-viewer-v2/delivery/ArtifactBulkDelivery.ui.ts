import type { Html } from '@effect/ui/html'
import type { ArtifactDeliveryCapability, ArtifactDeliveryMode } from '@humanlayer/ui/artifact-viewer-v2'
import { BulkDeliveryControl } from '@humanlayer/ui/artifact-viewer-v2/delivery/BulkDeliveryControl.ui'

// The model of `useCommentSendCommandPaletteActionsAndHotkeys` as data and messages: a copy-only capability copies,
// any other delivers, switches the mode and, after a failed resolve, resolves the sent comments.
//   ArtifactBulkDelivery(h, { capability, mode, count, pending, error, onCopy: () => msg, onDeliver: (mode) => msg,
//     onModeChange: (mode) => msg, onResolveSentComments: (() => msg) | null, isNarrow?, primaryLabel?, class? })
// Give `key` when more than one is drawn in a view.
export const ArtifactBulkDelivery = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string | undefined
		readonly capability: ArtifactDeliveryCapability
		readonly mode: ArtifactDeliveryMode
		readonly count: number
		readonly pending: boolean
		readonly error: string | null
		readonly onCopy: () => Msg
		readonly onDeliver: (mode: ArtifactDeliveryMode) => Msg
		readonly onModeChange: (mode: ArtifactDeliveryMode) => Msg
		readonly onResolveSentComments: (() => Msg) | null
		readonly isNarrow?: boolean | undefined
		readonly primaryLabel?: string | undefined
		readonly class?: string | undefined
	},
) => {
	const { capability } = input
	if (capability.kind === 'copy') {
		return BulkDeliveryControl(h, {
			key: input.key,
			capability,
			mode: input.mode,
			count: input.count,
			pending: input.pending,
			error: input.error,
			onCopy: input.onCopy,
			isNarrow: input.isNarrow,
			primaryLabel: input.primaryLabel,
			class: input.class,
		})
	}
	return BulkDeliveryControl(h, {
		key: input.key,
		capability,
		mode: input.mode,
		count: input.count,
		pending: input.pending,
		error: input.error,
		onDeliver: input.onDeliver,
		onModeChange: input.onModeChange,
		onResolveSentComments: input.onResolveSentComments,
		isNarrow: input.isNarrow,
		primaryLabel: input.primaryLabel,
		class: input.class,
	})
}
