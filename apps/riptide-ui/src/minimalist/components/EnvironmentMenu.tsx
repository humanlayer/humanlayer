import type { Session } from '@humanlayer/db/tables/sessions'
import { Island } from '@humanlayer/ui/effect-ui/Island'

import {
	EnvironmentMenu as EnvironmentMenuPort,
	EnvironmentMenuEvents,
} from '@/minimalist/components/EnvironmentMenu.ui'
import type { HostView } from '@/minimalist/lib/data'
import { useUi } from '@/minimalist/lib/ui-state'

/**
 * Where the session runs, as one quiet chip: host and branch. The directory and
 * editor actions sit behind it, since you only need them when you want the files.
 */
export function EnvironmentMenu({ session, host }: { session: Session; host: HostView | null }) {
	const { showToast } = useUi()
	return (
		<Island
			component={EnvironmentMenuPort}
			props={{ session, host }}
			onEmit={(event) =>
				EnvironmentMenuEvents.match(event, {
					RequestedToast: ({ text }) => showToast(text),
				})
			}
		/>
	)
}
