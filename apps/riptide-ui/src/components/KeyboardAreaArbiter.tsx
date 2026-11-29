import { Island } from '@humanlayer/ui/effect-ui/Island'

import { KeyboardAreaArbiter as KeyboardAreaArbiterUi } from './KeyboardAreaArbiter.ui'

/** The sole document-level owner of spatial pointer/wheel keyboard arbitration. */
export function KeyboardAreaArbiter() {
	return <Island component={KeyboardAreaArbiterUi} props={{}} />
}
