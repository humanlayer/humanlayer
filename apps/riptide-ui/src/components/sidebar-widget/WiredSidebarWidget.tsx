import { Island } from '@humanlayer/ui/effect-ui/Island'

import { useSessionDetail } from '@/components/session-detail/session-detail-context'
import { useOptionalSessionDiff } from '@/components/session-detail/session-diff-context'
import { useTaskDiffVisibilityStoreApi } from '@/hooks/stores/taskDiffVisibilityStore'

import { WiredSidebarWidget as WiredSidebarWidgetUi } from './WiredSidebarWidget.ui'

/**
 * The sidebar widget for the desktop session detail page: minimap, artifacts,
 * tips, and todos tabs, plus the fork selector when fork mode is
 * active. Pulls session state from useSessionDetail() and owns the minimap
 * click handler (focus + scroll-to-event) and the tab-cycle hotkeys.
 */
export function WiredSidebarWidget({ pendingFullscreenArtifactId }: { pendingFullscreenArtifactId?: string }) {
	const detail = useSessionDetail()
	const taskDiffReview = useOptionalSessionDiff()
	if (taskDiffReview === null) {
		return (
			<Island
				component={WiredSidebarWidgetUi}
				props={{ pendingFullscreenArtifactId, detail, taskDiffReview: null, visibilityStore: null }}
			/>
		)
	}
	return (
		<WiredSidebarWidgetWithDiff
			pendingFullscreenArtifactId={pendingFullscreenArtifactId}
			detail={detail}
			taskDiffReview={taskDiffReview}
		/>
	)
}

// A session with a task has the task's visibility store above it; one without has neither the store nor a review.
function WiredSidebarWidgetWithDiff({
	pendingFullscreenArtifactId,
	detail,
	taskDiffReview,
}: {
	pendingFullscreenArtifactId: string | undefined
	detail: ReturnType<typeof useSessionDetail>
	taskDiffReview: NonNullable<ReturnType<typeof useOptionalSessionDiff>>
}) {
	const visibilityStore = useTaskDiffVisibilityStoreApi()
	return (
		<Island
			component={WiredSidebarWidgetUi}
			props={{ pendingFullscreenArtifactId, detail, taskDiffReview, visibilityStore }}
		/>
	)
}
