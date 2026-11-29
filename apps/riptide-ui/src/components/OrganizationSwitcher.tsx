import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Predicate } from 'effect'
import type { Dispatch, SetStateAction } from 'react'

import { OrganizationSwitcher as OrganizationSwitcherUi } from './OrganizationSwitcher.ui'

export function OrganizationSwitcher({
	isOpen,
	setIsOpen,
}: {
	isOpen: boolean
	setIsOpen: Dispatch<SetStateAction<boolean>>
}) {
	return (
		<Island
			component={OrganizationSwitcherUi}
			props={{ isOpen }}
			onEmit={(event) => setIsOpen(Predicate.isTagged(event, 'RequestedOpen'))}
		/>
	)
}
