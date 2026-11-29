import { Island } from '@humanlayer/ui/effect-ui/Island'

import { PierreCodeFence as PierreCodeFenceUi } from './PierreCodeFence.ui'

/** Code fence rendered with Pierre's single-file viewer so tokenization happens in the
 * worker pool mounted by WiredDiffWorkerPoolProvider — same pipeline as the diff views. */
export function PierreCodeFence({ code, language }: { code: string; language?: string }) {
	return <Island component={PierreCodeFenceUi} props={{ code, language }} />
}
