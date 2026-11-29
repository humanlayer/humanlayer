import { Island } from '@humanlayer/ui/effect-ui/Island'

import { PostHogHandler as PostHogHandlerUi } from './PostHogHandler.ui'

/**
 * Initializes PostHog once and identifies the authenticated WorkOS user.
 * Renders nothing.
 */
export function PostHogHandler() {
	return <Island component={PostHogHandlerUi} props={{}} />
}
