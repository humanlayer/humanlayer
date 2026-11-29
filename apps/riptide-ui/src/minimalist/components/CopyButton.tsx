import { Island } from '@humanlayer/ui/effect-ui/Island'

import { CopyButton as CopyButtonUi } from '@/minimalist/components/CopyButton.ui'
import { useUi } from '@/minimalist/lib/ui-state'

/**
 * Copy what `text` returns when clicked, and show a check mark for a moment. `text` runs
 * at click time, so it can read the page (a code block's rendered text).
 */
export function CopyButton({ text, label, className }: { text: () => string; label: string; className?: string }) {
	const { showToast } = useUi()
	return (
		<Island component={CopyButtonUi} props={{ text, label, className }} onEmit={(event) => showToast(event.text)} />
	)
}
