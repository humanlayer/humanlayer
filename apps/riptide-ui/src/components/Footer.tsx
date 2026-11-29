import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Predicate } from 'effect'

import { useUpdate } from '@/hooks/use-update'

import { Footer as FooterUi } from './Footer.ui'

export function Footer() {
	const { update, isDownloading, setUpdateModalOpen } = useUpdate()

	return (
		<Island
			component={FooterUi}
			props={{ update, isDownloading }}
			onEmit={(event) => {
				if (Predicate.isTagged(event, 'RequestedOpenUpdateModal')) {
					setUpdateModalOpen(true)
				}
			}}
		/>
	)
}
