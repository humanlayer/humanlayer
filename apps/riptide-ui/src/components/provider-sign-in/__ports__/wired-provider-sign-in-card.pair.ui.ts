import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ProviderSignInTerminalFallback } from '../ProviderSignInTerminalFallback.ui'
import { WiredProviderSignInCard } from '../WiredProviderSignInCard.ui'

// Draws the ported WiredProviderSignInCard as the app does: the terminal fallback in the `children` slot when asked.
export const WiredProviderSignInCardPairDemo = Html.component({
	name: 'WiredProviderSignInCardPairDemo',
	props: Schema.Struct({
		hostId: Schema.NullOr(Schema.String),
		provider: Schema.Literals(['claude', 'codex']),
		variant: Schema.Literals(['card', 'inline']),
		withFallback: Schema.Boolean,
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const { hostId, provider, variant, withFallback } = h.props
		const onEmit = { SignedIn: () => undefined }
		if (!withFallback) {
			return WiredProviderSignInCard(h, { props: { hostId, provider, variant }, onEmit })
		}
		return WiredProviderSignInCard(h, {
			props: { hostId, provider, variant, hasChildren: true },
			onEmit,
			slots: { children: ProviderSignInTerminalFallback(h, { provider }) },
		})
	},
})
