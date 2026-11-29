import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Match } from 'effect'
import type { FC } from 'react'

import { SessionsEmptyState as SessionsEmptyStateUi } from './SessionsEmptyState.ui'

export interface SessionsEmptyStateProps {
	onCreateSession?: () => void
	onOpenCommandPalette?: () => void
}

export const SessionsEmptyState: FC<SessionsEmptyStateProps> = ({ onCreateSession, onOpenCommandPalette }) => {
	return (
		<Island
			component={SessionsEmptyStateUi}
			props={{}}
			onEmit={(event) =>
				Match.value(event).pipe(
					Match.tags({
						RequestedCreateSession: () => onCreateSession?.(),
						RequestedOpenCommandPalette: () => onOpenCommandPalette?.(),
					}),
					Match.exhaustive,
				)
			}
		/>
	)
}
