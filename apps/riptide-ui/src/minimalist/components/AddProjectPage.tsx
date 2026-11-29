import { Island } from '@humanlayer/ui/effect-ui/Island'

import { AddProjectPage as AddProjectPagePort, AddProjectPageEvents } from '@/minimalist/components/AddProjectPage.ui'
import { useUi } from '@/minimalist/lib/ui-state'

/**
 * One repository, where it already lives, and what each worktree needs. More
 * repositories and per-host paths live in the project's settings afterwards.
 */
export function AddProjectPage() {
	const { showToast } = useUi()
	return (
		<Island
			component={AddProjectPagePort}
			props={{}}
			onEmit={(event) =>
				AddProjectPageEvents.match(event, {
					RequestedToast: ({ text }) => showToast(text),
				})
			}
		/>
	)
}
