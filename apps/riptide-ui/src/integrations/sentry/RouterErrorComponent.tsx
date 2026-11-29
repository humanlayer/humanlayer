import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { ErrorComponentProps } from '@tanstack/react-router'

import { RouterErrorComponent as RouterErrorComponentUi } from './RouterErrorComponent.ui'

/**
 * Error component for TanStack Router's defaultErrorComponent.
 * Receives { error, info, reset } props from the router.
 */
export function RouterErrorComponent({ error, info, reset }: ErrorComponentProps) {
	return (
		<Island
			component={RouterErrorComponentUi}
			props={{ error, info }}
			onEmit={() => reset()}
			islandKey="router-error"
		/>
	)
}
