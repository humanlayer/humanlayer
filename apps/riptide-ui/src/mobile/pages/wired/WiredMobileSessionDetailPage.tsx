import { Island } from '@humanlayer/ui/effect-ui/Island'

import { WiredMobileSessionDetailPage as WiredMobileSessionDetailPageUi } from './WiredMobileSessionDetailPage.ui'

interface WiredMobileSessionDetailPageProps {
	sessionId: string
}

/**
 * Wired mobile session detail page.
 *
 * Fetches events + approvals + artifacts. Composer, permissions, and approval
 * wiring live in the hooks' ports (useMobileSessionControls, useMobileApprovalFlow)
 * so the page stays focused on data-to-props.
 */
export function WiredMobileSessionDetailPage({ sessionId }: WiredMobileSessionDetailPageProps) {
	return <Island component={WiredMobileSessionDetailPageUi} props={{ sessionId }} />
}
