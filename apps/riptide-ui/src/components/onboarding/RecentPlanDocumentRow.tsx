import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { RecentPlanDocument } from '@/hooks/live-queries/useRecentPlanDocuments'

import { RecentPlanDocumentRow as RecentPlanDocumentRowUi } from './RecentPlanDocumentRow.ui'

interface RecentPlanDocumentRowProps {
	document: RecentPlanDocument
	userId: string
}

export function RecentPlanDocumentRow({ document }: RecentPlanDocumentRowProps) {
	return (
		<Island
			component={RecentPlanDocumentRowUi}
			props={{ document }}
			islandKey={`recent-plan-document-${document.id}`}
		/>
	)
}
