import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { useAuth } from '@workos-inc/authkit-react'
import { Schema, Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { apiQueryStream } from '@/effect-ui/query.ui'

const AdminRequestQueueBadgeMessage = UiSchema.TaggedEnum({
	ChangedIsAdmin: { isAdmin: Schema.Boolean },
	ChangedCount: { count: Schema.UndefinedOr(Schema.Number) },
})

const isAdminOf = (auth: ReturnType<typeof useAuth>) => auth.roles?.includes('admin') ?? false

// The unread access request count for admins, at the end of a sidebar row: `AdminRequestQueueBadge(h, { key? })`.
export const AdminRequestQueueBadge = Html.component({
	name: 'AdminRequestQueueBadge',
	model: Schema.Struct({ isAdmin: Schema.Boolean, count: Schema.UndefinedOr(Schema.Number) }),
	message: AdminRequestQueueBadgeMessage,
}).make({
	init: () => ({ isAdmin: isAdminOf(readBridge(AuthBridge)), count: undefined }),
	update: {
		ChangedIsAdmin: ($, { isAdmin }) => $.evolve({ isAdmin }),
		ChangedCount: ($, { count }) => $.evolve({ count }),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'admin-request-queue-badge-auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map(isAdminOf),
				Stream.changes,
				Stream.map((isAdmin) => AdminRequestQueueBadgeMessage.ChangedIsAdmin({ isAdmin })),
			),
		),
		// `enabled: isAdmin`: a query that is not enabled reports nothing the badge would show.
		model.isAdmin &&
			Subscription.make('admin-request-queue-badge-count', [model.isAdmin], ([isAdmin]) =>
				apiQueryStream(({ queryClient }) =>
					queryClient.auth.admin.accessRequests.unreadCount.queryOptions({
						input: {},
						enabled: isAdmin,
						refetchInterval: 60_000,
						refetchOnWindowFocus: true,
					}),
				).pipe(
					Stream.map((result) => AdminRequestQueueBadgeMessage.ChangedCount({ count: result.data?.count })),
				),
			),
	],
	view: (h, model) => {
		if (!model.isAdmin || !model.count) {
			return h.text('')
		}
		return h.span
			.class(
				'ml-auto inline-flex h-5 min-w-5 items-center justify-center border border-[#f38ba8] bg-[rgba(243,139,168,0.2)] px-1 text-[11px] text-[#f38ba8]',
			)
			.children(String(model.count))
	},
})
