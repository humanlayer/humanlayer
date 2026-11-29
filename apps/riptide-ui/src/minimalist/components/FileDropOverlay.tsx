import { Island } from '@humanlayer/ui/effect-ui/Island'

import { FileDropOverlay as FileDropOverlayUi } from './FileDropOverlay.ui'

/** Shown while a file drag is over the window and a composer can take it; the drop lands anywhere. */
export function FileDropOverlay() {
	return <Island component={FileDropOverlayUi} props={{}} />
}
