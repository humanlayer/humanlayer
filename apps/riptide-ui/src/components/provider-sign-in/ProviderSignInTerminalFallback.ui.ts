import type { Html } from '@effect/ui/html'

import type { ProviderSignInProvider } from './ProviderSignInCard'
import { TERMINAL_COMMANDS } from './ProviderSignInTerminalFallback'
import { SetupCommandList } from './SetupCommandList.ui'

// `key` names the list of commands when the caller draws this fallback more than once (one per host row).
/** The pre-in-app sign-in path, tucked behind a collapsed disclosure so it stays a fallback. */
export const ProviderSignInTerminalFallback = <Msg>(
	h: Html.H<Msg>,
	input: { readonly provider: ProviderSignInProvider; readonly key?: string | undefined },
) =>
	h.details
		.class('text-xs text-muted-foreground')
		.children(
			h.summary.class('cursor-pointer hover:text-foreground').children('Use the terminal instead'),
			h.div
				.class('mt-2')
				.children(
					SetupCommandList(h, { key: input.key, props: { commands: TERMINAL_COMMANDS[input.provider] } }),
				),
		)
