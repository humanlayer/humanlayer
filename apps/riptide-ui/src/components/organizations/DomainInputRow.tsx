import { Island } from '@humanlayer/ui/effect-ui/Island'
import { useState } from 'react'

import { DomainInputRow as DomainInputRowUi, DomainInputRowEvents } from './DomainInputRow.ui'

interface DomainInputRowProps {
	value: string
	onChange: (value: string) => void
	onRemove: () => void
	disabled?: boolean
	error?: string
}

export function DomainInputRow({ value, onChange, onRemove, disabled, error }: DomainInputRowProps) {
	// The island owns the text from here on; the caller keys the row by the form field's id.
	const [initialValue] = useState(value)
	return (
		<Island
			component={DomainInputRowUi}
			props={{ initialValue, disabled, error }}
			onEmit={(event) =>
				DomainInputRowEvents.match(event, {
					ChangedValue: ({ value: next }) => onChange(next),
					RequestedRemove: () => onRemove(),
				})
			}
		/>
	)
}
