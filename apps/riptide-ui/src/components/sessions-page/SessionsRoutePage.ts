import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { isMobileStream, readIsMobileNow } from '@humanlayer/ui/hooks/use-mobile'
import { opaque } from '@humanlayer/ui/runtime/opaque'
import { Schema, Stream } from 'effect'

import { hotkeyScopeStream } from '@/app/hotkeys'
import { SessionsPage } from '@/components/sessions-page/SessionsPage'
import type { SessionsRouteTab, SessionsRouteTo } from '@/components/sessions-page/sessionsRoute'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { WiredMobileTasksListPage } from '@/mobile/pages/wired/WiredMobileTasksListPage'

const SessionsRoutePageMessage = UiSchema.TaggedEnum({ ChangedIsMobile: { isMobile: Schema.Boolean } })

// The sessions route: the mobile tasks list on a narrow viewport, otherwise the sessions page under the
// `SESSIONS_LIST` hotkey scope. Draw it as `SessionsRoutePage(h, { props: { tab, routeTo } })`.
export const SessionsRoutePage = Html.component({
	name: 'SessionsRoutePage',
	props: Schema.Struct({ tab: opaque<SessionsRouteTab>(), routeTo: opaque<SessionsRouteTo>() }),
	model: Schema.Struct({ isMobile: Schema.Boolean }),
	message: SessionsRoutePageMessage,
	restore: false,
}).make({
	init: () => ({ isMobile: readIsMobileNow() }),
	update: { ChangedIsMobile: ($, { isMobile }) => $.evolve({ isMobile }) },
	subscriptions: ({ model }) => [
		Subscription.make(
			'is-mobile',
			isMobileStream().pipe(Stream.map((isMobile) => SessionsRoutePageMessage.ChangedIsMobile({ isMobile }))),
		),
		!model.isMobile &&
			Subscription.make(
				'sessions-list-scope',
				hotkeyScopeStream({ scope: HOTKEY_SCOPES.SESSIONS_LIST, componentName: 'SessionsListPage' }),
			),
	],
	view: (h, model) => {
		const { tab, routeTo } = h.props
		if (model.isMobile) {
			return WiredMobileTasksListPage(h, { props: { tab, routeTo } })
		}
		return h.div
			.class('flex flex-col h-full overflow-hidden')
			.children(SessionsPage(h, { props: { tab, routeTo } }))
	},
})
