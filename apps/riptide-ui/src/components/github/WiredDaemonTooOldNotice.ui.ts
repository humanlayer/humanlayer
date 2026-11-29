import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'

import { navigate } from '@/effect-ui/router.ui'

import { DaemonTooOldNotice } from './DaemonTooOldNotice.ui'

const WiredDaemonTooOldNoticeMessage = UiSchema.TaggedEnum({ ClickedOpenDaemonSettings: {} })

const OpenDaemonSettings = Command.make('app/github/OpenDaemonSettings', {}, () =>
	navigate({ to: '/settings/daemons' }).pipe(Effect.ignore, Effect.as(Component.noop)),
)

/**
 * Daemon settings is the one screen that fixes this on either kind of host: it relaunches a
 * packaged daemon and it mints the token for the `@humanlayer/cli` launch command, which is the
 * only route on a platform the app is not published for.
 */
export const WiredDaemonTooOldNotice = Html.component({
	name: 'WiredDaemonTooOldNotice',
	props: Schema.Struct({ hostName: Schema.NullOr(Schema.String) }),
	model: Schema.Struct({}),
	message: WiredDaemonTooOldNoticeMessage,
}).make({
	init: () => ({}),
	update: {
		ClickedOpenDaemonSettings: ($) => $.run(OpenDaemonSettings.make({})),
	},
	view: (h) =>
		DaemonTooOldNotice(h, {
			hostName: h.props.hostName,
			onOpenDaemonSettings: WiredDaemonTooOldNoticeMessage.ClickedOpenDaemonSettings(),
		}),
})
