import { Island } from '@humanlayer/ui/effect-ui/Island'

import { Notifier as NotifierPort } from '@/minimalist/components/Notifier.ui'

/**
 * Tells you when something needs you:
 * - your session finishes, fails or needs approval while the window is in the
 *   background (in the app, the sidebar dots cover that);
 * - a teammate or an agent comments on your document or diff. In the app that's
 *   a toast with Open; in the background, a sound and an OS notification.
 */
export function Notifier() {
	return <Island component={NotifierPort} props={{}} islandKey="notifier" />
}
