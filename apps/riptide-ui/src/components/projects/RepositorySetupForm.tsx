import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { HotkeyScope } from '@/hooks/hotkeys/scopes'

import type { ProjectCreatorFormValues } from './ProjectCreator'
import { RepositorySetupForm as RepositorySetupFormUi, RepositorySetupFormEvents } from './RepositorySetupForm.ui'

export type RepositoryDraft = ProjectCreatorFormValues['repositories'][number]

/** Shared dialog body; creation keeps the editor's compact layout. */
export function RepositorySetupForm({
	initial,
	onSave,
	onCancel,
	onBack,
	onBusyChange,
	hotkeyScope,
	disabled = false,
	adding = false,
}: {
	initial: RepositoryDraft
	onSave: (draft: RepositoryDraft) => Promise<void>
	onCancel: () => void
	onBack?: () => void
	onBusyChange: (busy: boolean) => void
	/** Scope of the dialog hosting this form, so Mod+Enter only fires while that dialog owns the keyboard. */
	hotkeyScope: HotkeyScope
	disabled?: boolean
	adding?: boolean
}) {
	return (
		<Island
			component={RepositorySetupFormUi}
			props={{ initial, onSave, hasBack: onBack !== undefined, hotkeyScope, disabled, adding }}
			onEmit={(event) =>
				RepositorySetupFormEvents.match(event, {
					RequestedCancel: () => onCancel(),
					RequestedBack: () => onBack?.(),
					ChangedBusy: ({ busy }) => onBusyChange(busy),
				})
			}
		/>
	)
}

export function repositoryRecipe(draft: RepositoryDraft) {
	return {
		remoteUrl: draft.remoteUrl,
		defaultBranch: draft.defaultBranch.trim(),
		default: draft.default,
		autoPushBranch: draft.autoPushBranch,
		copyGlobs: draft.copyGlobsText
			.split('\n')
			.map((glob) => glob.trim())
			.filter(Boolean),
		setupCommand: draft.setupCommand.trim() ? draft.setupCommand : undefined,
	}
}
