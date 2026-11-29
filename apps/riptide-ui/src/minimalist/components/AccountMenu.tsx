import { Island } from '@humanlayer/ui/effect-ui/Island'

import { AccountMenu as AccountMenuPort, AccountMenuEvents } from '@/minimalist/components/AccountMenu.ui'
import { useUi } from '@/minimalist/lib/ui-state'

/** The sidebar's footer: who you are and which host is online; its menu has usage, settings and organizations. */
export function AccountMenu() {
	const { showToast } = useUi()
	return (
		<Island
			component={AccountMenuPort}
			props={{}}
			onEmit={(event) =>
				AccountMenuEvents.match(event, {
					RequestedToast: ({ text }) => showToast(text),
				})
			}
		/>
	)
}
