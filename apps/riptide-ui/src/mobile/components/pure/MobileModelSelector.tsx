import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { FC } from 'react'

import { MobileModelSelector as MobileModelSelectorUi, MobileModelSelectorEvents } from './MobileModelSelector.ui'

export interface MobileModelOption {
	value: string
	label: string
}

export interface MobileModelSelectorProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	value: string
	options: readonly MobileModelOption[]
	onChange: (value: string) => void
}

/**
 * Bottom-Sheet model picker for mobile. Pure component — caller owns state
 * and supplies the option list. Selecting an option fires onChange and closes the sheet.
 */
export const MobileModelSelector: FC<MobileModelSelectorProps> = ({ open, onOpenChange, value, options, onChange }) => (
	<Island
		component={MobileModelSelectorUi}
		props={{ open, value, options }}
		onEmit={(event) =>
			MobileModelSelectorEvents.match(event, {
				Picked: ({ value: next }) => onChange(next),
				RequestedClose: () => onOpenChange(false),
			})
		}
	/>
)
