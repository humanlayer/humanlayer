import { Island } from '../../effect-ui/Island'
import type { ArtifactDeliveryCapability, ArtifactDeliveryMode } from '../../artifact-viewer-v2/delivery/types'
import type { DiffStyle } from '../diff-style-provider'
import type { DiffComparison } from './diff-comparison-control'
import type { DiffFileSort } from './diff-file-sort-toggle'
import { DiffHeaderBar as DiffHeaderBarUi } from './diff-header-bar.ui'

export interface DiffHeaderReviewActions {
	markAllReviewed: () => void
	markAllUnreviewed: () => void
	collapseAll: () => void
	expandAll: () => void
	/** Runs after the reader confirms; clears every review mark for the task. */
	resetReview: () => void
}

export interface DiffHeaderBarProps {
	diffStyle: DiffStyle
	onDiffStyleChange: (style: DiffStyle) => void
	/** False when the pane is too narrow for split view; the toggle then shows unified and is unavailable. */
	splitViewFits?: boolean
	reviewedCount: number
	totalCount: number
	collapsedCount: number
	reviewedLines: number
	totalLines: number
	hideReviewed: boolean
	onHideReviewedChange: (hideReviewed: boolean) => void
	fileSort?: DiffFileSort
	onFileSortChange?: (sort: DiffFileSort) => void
	comparison?: DiffComparison
	onComparisonChange?: (comparison: DiffComparison) => void
	reviewActions?: DiffHeaderReviewActions
	openCommentCount?: number
	deliveryCapability?: ArtifactDeliveryCapability
	deliveryMode?: ArtifactDeliveryMode
	onDeliveryModeChange?: (mode: ArtifactDeliveryMode) => void
	onDeliverComments?: (mode: ArtifactDeliveryMode) => void
	onCopyComments?: () => void
	deliveryPending?: boolean
	deliveryError?: string | null
	onResolveSentComments?: (() => void) | null
	onCopyReviewLink?: () => void
	commentsPanelOpen?: boolean
	onCommentsPanelToggle?: () => void
	isFullscreen?: boolean
	onFullscreenToggle?: () => void
	onClose: () => void
}

export function DiffHeaderBar({
	diffStyle,
	onDiffStyleChange,
	splitViewFits = true,
	reviewedCount,
	totalCount,
	collapsedCount,
	reviewedLines,
	totalLines,
	hideReviewed,
	onHideReviewedChange,
	fileSort,
	onFileSortChange,
	comparison,
	onComparisonChange,
	reviewActions,
	openCommentCount = 0,
	deliveryCapability,
	deliveryMode = 'send-and-resolve',
	onDeliveryModeChange,
	onDeliverComments,
	onCopyComments,
	deliveryPending = false,
	deliveryError,
	onResolveSentComments,
	onCopyReviewLink,
	commentsPanelOpen = false,
	onCommentsPanelToggle,
	isFullscreen = false,
	onFullscreenToggle,
	onClose,
}: DiffHeaderBarProps) {
	return (
		<Island
			component={DiffHeaderBarUi}
			props={{
				diffStyle,
				splitViewFits,
				reviewedCount,
				totalCount,
				collapsedCount,
				reviewedLines,
				totalLines,
				hideReviewed,
				fileSort: onFileSortChange ? fileSort : undefined,
				comparison: onComparisonChange ? comparison : undefined,
				hasReviewActions: reviewActions !== undefined,
				openCommentCount,
				deliveryCapability,
				deliveryMode,
				canChangeDeliveryMode: onDeliveryModeChange !== undefined,
				canDeliverComments: onDeliverComments !== undefined,
				canCopyComments: onCopyComments !== undefined,
				deliveryPending,
				deliveryError,
				canResolveSentComments: Boolean(onResolveSentComments),
				canCopyReviewLink: onCopyReviewLink !== undefined,
				commentsPanelOpen,
				canToggleCommentsPanel: onCommentsPanelToggle !== undefined,
				isFullscreen,
				canToggleFullscreen: onFullscreenToggle !== undefined,
			}}
			onEmit={(event) => {
				switch (event._tag) {
					case 'RequestedDiffStyle':
						onDiffStyleChange(event.style)
						break
					case 'RequestedHideReviewed':
						onHideReviewedChange(event.hideReviewed)
						break
					case 'RequestedFileSort':
						onFileSortChange?.(event.sort)
						break
					case 'RequestedComparison':
						onComparisonChange?.(event.comparison)
						break
					case 'RequestedMarkAllReviewed':
						reviewActions?.markAllReviewed()
						break
					case 'RequestedMarkAllUnreviewed':
						reviewActions?.markAllUnreviewed()
						break
					case 'RequestedCollapseAll':
						reviewActions?.collapseAll()
						break
					case 'RequestedExpandAll':
						reviewActions?.expandAll()
						break
					case 'RequestedResetReview':
						reviewActions?.resetReview()
						break
					case 'RequestedDeliveryMode':
						onDeliveryModeChange?.(event.mode)
						break
					case 'RequestedDeliverComments':
						onDeliverComments?.(event.mode)
						break
					case 'RequestedCopyComments':
						onCopyComments?.()
						break
					case 'RequestedResolveSentComments':
						onResolveSentComments?.()
						break
					case 'RequestedCopyReviewLink':
						onCopyReviewLink?.()
						break
					case 'RequestedToggleCommentsPanel':
						onCommentsPanelToggle?.()
						break
					case 'RequestedToggleFullscreen':
						onFullscreenToggle?.()
						break
					case 'RequestedClose':
						onClose()
						break
				}
			}}
		/>
	)
}
