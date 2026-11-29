import { Island } from '@humanlayer/ui/effect-ui/Island'

import { DynamicDocumentTitle as DynamicDocumentTitleUi } from './DynamicDocumentTitle.ui'

// Draws nothing: the port keeps the tab's title in step (the React version rendered a hoisted `<title>`).
export function DynamicDocumentTitle() {
	return <Island component={DynamicDocumentTitleUi} props={{}} />
}
