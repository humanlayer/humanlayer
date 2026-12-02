import type { Html } from '@effect/ui/html'

import { FastModeWarningDialog } from '@/components/FastModeWarningDialog.ui'
import { MobileEffortSelector } from '@/mobile/components/pure/MobileEffortSelector.ui'
import {
	MobileInput,
	type MobileInputAttachment,
	type MobileInputStatusTone,
} from '@/mobile/components/pure/MobileInput.ui'
import { MobileModelSelector } from '@/mobile/components/pure/MobileModelSelector.ui'
import {
	type MobileActionButtonsMessages,
	type MobileInfoRowMessages,
	type MobileSessionControls,
	mobileContextCounter,
	mobileInputActionButtons,
	mobileInputInfoRow,
	type SessionLike,
} from '@/mobile/hooks/useMobileSessionControls.ui'

export function getStatusTone(status?: string | null): MobileInputStatusTone {
	switch (status) {
		case 'launching':
		case 'resuming':
			return 'accent'
		case 'running':
		case 'ready_for_input':
			return 'success'
		case 'needs_approval':
		case 'interrupt_requested':
		case 'interrupted':
		case 'lost':
			return 'warning'
		case 'failed':
			return 'error'
		case 'draft':
			return 'muted'
		default:
			return 'default'
	}
}

// What `useMobileSessionControls` kept as state, which the page that draws the composer keeps in its Model.
export interface WiredMobileSessionComposerState {
	readonly inputValue: string
	readonly attachments: ReadonlyArray<MobileInputAttachment>
	readonly pendingUploadCount: number
	readonly isModelSelectorOpen: boolean
	readonly isEffortSelectorOpen: boolean
	readonly fastModePendingEnable: boolean
}

// Each callback of the hook's value, as the page's message. `RequestedSend` is `handleComposerSend`: the page's update
// sends the trimmed draft to `onDenySubmit` and clears it while `isDenying`, else runs the send of the hook.
export interface WiredMobileSessionComposerMessages<Msg>
	extends MobileInfoRowMessages<Msg>, MobileActionButtonsMessages<Msg> {
	readonly UpdatedInput: (value: string) => NoInfer<Msg>
	readonly RequestedSend: NoInfer<Msg>
	readonly RemovedAttachment: (id: string) => NoInfer<Msg>
	readonly RequestedInterrupt: NoInfer<Msg>
	readonly CancelledDeny: NoInfer<Msg> | undefined
	readonly ClickedModel: NoInfer<Msg>
	readonly ClickedEffort: NoInfer<Msg>
	readonly ToggledFastMode: (next: boolean) => NoInfer<Msg>
	readonly RequestedSendComments: NoInfer<Msg>
	readonly PickedModel: (value: string) => NoInfer<Msg>
	readonly RequestedModelSelectorOpenChange: (open: boolean) => NoInfer<Msg>
	readonly PickedEffort: (value: string) => NoInfer<Msg>
	readonly RequestedEffortSelectorOpenChange: (open: boolean) => NoInfer<Msg>
	readonly RequestedFastModeWarningOpenChange: (open: boolean) => NoInfer<Msg>
	readonly ConfirmedFastMode: (dontAskAgain: boolean) => NoInfer<Msg>
}

/**
 * The composer of the mobile session page: the input with its model, effort and Fast Mode controls, the two pickers, and
 * the Fast Mode warning. A fragment in React, so it returns the nodes for the caller to spread into `.children(...)`.
 *   h.div.children(WiredMobileSessionComposer(h, { session, canSendPrompt, controls, state, isDenying, commentsUnresolvedCount,
 *     archiveShortcutKeys, showArchive, messages }))
 * `controls` is `mobileSessionControlsOf(...)`; `showArchive` is whether the page has `onToggleArchive`.
 */
export const WiredMobileSessionComposer = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly session: SessionLike | undefined
		readonly canSendPrompt: boolean
		readonly controls: MobileSessionControls
		readonly state: WiredMobileSessionComposerState
		readonly isDenying: boolean
		readonly commentsUnresolvedCount: number
		readonly archiveShortcutKeys: readonly string[]
		readonly showArchive: boolean
		readonly messages: WiredMobileSessionComposerMessages<Msg>
	},
) => {
	const { session, canSendPrompt, controls, state, isDenying, messages } = input
	const selectedModelLabel =
		controls.modelOptions.find((option) => option.value === controls.selectedModel)?.label ?? controls.selectedModel
	return [
		MobileInput(h, {
			value: state.inputValue,
			onChange: messages.UpdatedInput,
			onSend: () => messages.RequestedSend,
			disabled: !session || !canSendPrompt || controls.isResponseEditorDisabled,
			submitDisabled: isDenying ? false : controls.isSubmitDisabled,
			statusLabel: isDenying ? 'TELL CLAUDE WHAT TO DO DIFFERENTLY' : (controls.statusLabel ?? undefined),
			statusTone: isDenying ? 'error' : getStatusTone(session?.status),
			actionButtons: mobileInputActionButtons(h, {
				session,
				controls,
				archiveShortcutKeys: input.archiveShortcutKeys,
				showArchive: input.showArchive,
				messages,
			}),
			submitMode: controls.submitMode,
			attachments: state.attachments,
			onRemoveAttachment: messages.RemovedAttachment,
			pendingUploadCount: state.pendingUploadCount,
			onInterrupt: () => messages.RequestedInterrupt,
			interruptDisabled: controls.isInterruptDisabled,
			denyMode: isDenying,
			onCancelDeny: messages.CancelledDeny === undefined ? undefined : () => messages.CancelledDeny,
			modelLabel: selectedModelLabel,
			onModelClick: () => messages.ClickedModel,
			modelDisabled: !session || controls.isAgentSettingsLocked || session.status === 'interrupt_requested',
			showEffort: controls.effortSupported,
			effortLabel: controls.effortLabel,
			onEffortClick: () => messages.ClickedEffort,
			effortDisabled: controls.isEffortDisabled,
			showFastMode: controls.fastModeSupported,
			fastModeEnabled: controls.fastModeEnabled,
			onFastModeToggle: messages.ToggledFastMode,
			fastModeDisabled: controls.isFastModeDisabled,
			contextCounter: mobileContextCounter(h, { key: 'context-counter', session }),
			infoRow: mobileInputInfoRow(h, { session, controls, messages }),
			commentsCount: input.commentsUnresolvedCount,
			onSendComments: () => messages.RequestedSendComments,
			sendCommentsDisabled: controls.isSendCommentsDisabled,
		}),
		MobileModelSelector(h, {
			props: { open: state.isModelSelectorOpen, value: controls.selectedModel, options: controls.modelOptions },
			onEmit: {
				Picked: ({ value }) => messages.PickedModel(value),
				RequestedClose: () => messages.RequestedModelSelectorOpenChange(false),
			},
		}),
		controls.effortSupported && controls.effortLevels.length > 0
			? MobileEffortSelector(h, {
					props: {
						open: state.isEffortSelectorOpen,
						value: controls.selectedEffort,
						levels: controls.effortLevels,
					},
					onEmit: {
						Picked: ({ value }) => messages.PickedEffort(value),
						RequestedClose: () => messages.RequestedEffortSelectorOpenChange(false),
					},
				})
			: null,
		controls.fastModeSupported
			? FastModeWarningDialog(h, {
					props: { open: state.fastModePendingEnable },
					onEmit: {
						RequestedOpenChange: ({ open }) => messages.RequestedFastModeWarningOpenChange(open),
						Confirmed: ({ dontAskAgain }) => messages.ConfirmedFastMode(dontAskAgain),
					},
				})
			: null,
	]
}
