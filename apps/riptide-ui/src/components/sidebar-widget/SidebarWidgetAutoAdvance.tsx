import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { FC } from 'react'

import { SidebarWidgetAutoAdvance as SidebarWidgetAutoAdvanceUi } from './SidebarWidgetAutoAdvance.ui'

/**
some of these can be optional since task screen
determines which to display based on workflow type and 
worktree timing (now / later / never)
*/
export interface SidebarWidgetAutoAdvanceProps {
	questionsToResearchEnabled: boolean
	onQuestionsToResearchChange?: (enabled: boolean) => void
	researchToDesignEnabled: boolean
	onResearchToDesignChange?: (enabled: boolean) => void
	planToWorktreeEnabled: boolean
	planAutoAdvanceLabel?: string
	planAutoAdvanceTitle?: string
	onPlanToWorktreeChange?: (enabled: boolean) => void
	worktreeToImplementationEnabled: boolean
	onWorktreeToImplementationChange?: (enabled: boolean) => void
	implementationToPrEnabled: boolean
	onImplementationToPrChange?: (enabled: boolean) => void
	isDisabled?: boolean
}

export const SidebarWidgetAutoAdvance: FC<SidebarWidgetAutoAdvanceProps> = ({
	questionsToResearchEnabled,
	onQuestionsToResearchChange,
	researchToDesignEnabled,
	onResearchToDesignChange,
	planToWorktreeEnabled,
	planAutoAdvanceLabel,
	planAutoAdvanceTitle,
	onPlanToWorktreeChange,
	worktreeToImplementationEnabled,
	onWorktreeToImplementationChange,
	implementationToPrEnabled,
	onImplementationToPrChange,
	isDisabled,
}) => {
	return (
		<Island
			component={SidebarWidgetAutoAdvanceUi}
			props={{
				questionsToResearchEnabled,
				questionsToResearchToggleable: onQuestionsToResearchChange !== undefined,
				researchToDesignEnabled,
				researchToDesignToggleable: onResearchToDesignChange !== undefined,
				planToWorktreeEnabled,
				planToWorktreeToggleable: onPlanToWorktreeChange !== undefined,
				planAutoAdvanceLabel,
				planAutoAdvanceTitle,
				worktreeToImplementationEnabled,
				worktreeToImplementationToggleable: onWorktreeToImplementationChange !== undefined,
				implementationToPrEnabled,
				implementationToPrToggleable: onImplementationToPrChange !== undefined,
				isDisabled,
			}}
			onEmit={({ step, enabled }) => {
				const handlers = {
					questionsToResearch: onQuestionsToResearchChange,
					researchToDesign: onResearchToDesignChange,
					planToWorktree: onPlanToWorktreeChange,
					worktreeToImplementation: onWorktreeToImplementationChange,
					implementationToPr: onImplementationToPrChange,
				}
				handlers[step]?.(enabled)
			}}
		/>
	)
}
