import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { FC } from 'react'

import { ArchivedSessionsEmptyState as ArchivedSessionsEmptyStateUi } from './ArchivedSessionsEmptyState.ui'

export interface ArchivedSessionsEmptyStateProps {
	onNavigateBack?: () => void
}

export const ArchivedSessionsEmptyState: FC<ArchivedSessionsEmptyStateProps> = ({ onNavigateBack }) => {
	return <Island component={ArchivedSessionsEmptyStateUi} props={{}} onEmit={() => onNavigateBack?.()} />
}
