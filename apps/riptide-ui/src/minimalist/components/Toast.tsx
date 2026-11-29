import { Island } from '@humanlayer/ui/effect-ui/Island'

import { Toast as ToastUi } from '@/minimalist/components/Toast.ui'
import { useUi } from '@/minimalist/lib/ui-state'

/**
 * The app's one toast. The live region stays mounted so screen readers hear each new
 * message, and the toast waits while the pointer or focus is on it. Every toast can be closed.
 */
export function Toast() {
	const { toast, dismissToast } = useUi()
	return <Island component={ToastUi} props={{ toast }} onEmit={(event) => dismissToast(event.id)} />
}
