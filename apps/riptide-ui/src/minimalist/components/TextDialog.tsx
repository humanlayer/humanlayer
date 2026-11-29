import { Island } from '@humanlayer/ui/effect-ui/Island'

import { TextDialog as TextDialogPort } from './TextDialog.ui'

export function TextDialog({
	title,
	initialValue,
	submitLabel,
	description,
	multiline = false,
	onSave,
	onClose,
}: {
	title: string
	initialValue: string
	submitLabel: string
	description?: string
	multiline?: boolean
	onSave: (value: string) => Promise<unknown>
	onClose: () => void
}) {
	return (
		<Island
			component={TextDialogPort}
			props={{ title, initialValue, submitLabel, description, multiline, onSave }}
			onEmit={() => onClose()}
		/>
	)
}
