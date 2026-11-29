import { Island } from '@humanlayer/ui/effect-ui/Island'

import {
	RightPaneControllerRegistration as RightPaneControllerRegistrationUi,
	RightPaneControllerRegistrationEvents,
} from './RightPaneControllerRegistration.ui'

export function RightPaneControllerRegistration({ expand }: { expand: () => void }) {
	return (
		<Island
			component={RightPaneControllerRegistrationUi}
			props={{}}
			onEmit={(event) =>
				RightPaneControllerRegistrationEvents.match(event, {
					RequestedExpand: () => expand(),
				})
			}
		/>
	)
}
