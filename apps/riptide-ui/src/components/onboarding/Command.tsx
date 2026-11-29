import { Island } from '@humanlayer/ui/effect-ui/Island'

import { Command as CommandUi } from './Command.ui'

export function Command({ children }: { children: string }) {
	return <Island component={CommandUi} props={{ command: children }} />
}
