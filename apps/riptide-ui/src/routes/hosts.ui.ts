import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema, Stream } from 'effect'

import { noLiveQueryRead, syncLiveQueryStream } from '@/effect-ui/live-query.ui'

// The sync context changing (sign-in, organization switch) restarts the query, as the hook's dependency did.
const hostsStream = () =>
	syncLiveQueryStream((q, { onlineHostsCollection }) =>
		q.from({ hosts: onlineHostsCollection }).orderBy(({ hosts }) => hosts.host_id, 'asc'),
	)

type HostsRead = Stream.Success<ReturnType<typeof hostsStream>>

export const HostsPageMessage = UiSchema.TaggedEnum({
	ChangedHosts: { read: opaque<HostsRead>() },
})

/** The `/hosts` route: every online host as JSON, ordered by host id. */
export const HostsPage = Html.component({
	name: 'HostsPage',
	props: Schema.Struct({}),
	model: Schema.Struct({ hostsRead: opaque<HostsRead>() }),
	message: HostsPageMessage,
	events: UiSchema.TaggedEnum({}),
}).make({
	init: () => ({ hostsRead: noLiveQueryRead() }),
	update: {
		ChangedHosts: ($, { read }) => $.evolve({ hostsRead: read }),
	},
	subscriptions: () => [
		Subscription.make('hosts', hostsStream().pipe(Stream.map((read) => HostsPageMessage.ChangedHosts({ read })))),
	],
	view: (h, { hostsRead }) => h.div.children(JSON.stringify(hostsRead.data)),
})
