import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { eq } from '@tanstack/db'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { WiredHostPressureBadge } from '@/components/host-stats/WiredHostPressureBadge.ui'
import { HostRenameControl } from '@/components/SessionInfoBar.ui'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { hostAliasesStream, upsertHostAlias } from '@/hooks/use-host-aliases.ui'

const HostAlias = Schema.Struct({ hostId: Schema.String, displayName: Schema.String })

// The id `(abc123)` the display name ends with.
const SHORT_ID_SUFFIX = /\s*\([a-f0-9]+\)$/

export const WiredSessionHostControlProps = Schema.Struct({
	sessionId: Schema.String,
	className: Schema.optional(Schema.String),
})

const WiredSessionHostControlMessage = UiSchema.TaggedEnum({
	ChangedSessionHost: { hostId: Schema.NullOr(Schema.String) },
	ChangedOnlineHostName: { hostName: Schema.NullOr(Schema.String) },
	ChangedHostAliases: { aliases: Schema.NullOr(Schema.Array(HostAlias)) },
	RequestedOpenRename: {},
	RequestedCloseRename: {},
	UpdatedRenameValue: { value: Schema.String },
	RequestedSaveRename: {},
})

type Model = {
	readonly hostId: string | null
	readonly onlineHostName: string | null
	readonly aliases: ReadonlyArray<typeof HostAlias.Type> | null
}

// The `hostDisplayName` memo: the saved alias, else the online host's name, else the short id.
const hostDisplayNameOf = (model: Model): string | null => {
	if (!model.hostId) {
		return null
	}
	const shortId = model.hostId.substring(0, 6)
	const alias = model.aliases?.find((a) => a.hostId === model.hostId)
	if (alias) {
		return `${alias.displayName} (${shortId})`
	}
	if (model.onlineHostName) {
		return `${model.onlineHostName} (${shortId})`
	}
	return shortId
}

// `upsertAlias.mutate(...)` then its toast: the toast does not wait for the request.
const SaveHostAlias = Command.make(
	'app/session-host-control/SaveHostAlias',
	{ args: { hostId: Schema.String, displayName: Schema.String } },
	({ hostId, displayName }) =>
		Effect.forkDetach(upsertHostAlias({ hostId, displayName }).pipe(Effect.ignore)).pipe(
			Effect.andThen(Effect.sync(() => toast.success(`Host renamed to "${displayName}"`))),
			Effect.as(Component.noop),
		),
)

// Host display name + rename popover for a session. Derives the name from the session row, saved aliases, and online
// host records, so it can render both in the breadcrumb (right sidebar collapsed) and in the sidebar header strip
// (right sidebar open).
// Draw it as `WiredSessionHostControl(h, { props: { sessionId, className? } })`.
export const WiredSessionHostControl = Html.component({
	name: 'WiredSessionHostControl',
	props: WiredSessionHostControlProps,
	model: Schema.Struct({
		hostId: Schema.NullOr(Schema.String),
		onlineHostName: Schema.NullOr(Schema.String),
		aliases: Schema.NullOr(Schema.Array(HostAlias)),
		renameOpen: Schema.Boolean,
		renameValue: Schema.String,
		triggerId: Schema.String,
	}),
	message: WiredSessionHostControlMessage,
	restore: false,
}).make({
	init: () => ({
		hostId: null,
		onlineHostName: null,
		aliases: null,
		renameOpen: false,
		renameValue: '',
		triggerId: `session-host-control-${crypto.randomUUID()}`,
	}),
	update: {
		ChangedSessionHost: ($, { hostId }) => $.evolve({ hostId }),
		ChangedOnlineHostName: ($, { hostName }) => $.evolve({ onlineHostName: hostName }),
		ChangedHostAliases: ($, { aliases }) => $.evolve({ aliases }),
		RequestedOpenRename: ($) => {
			const raw = hostDisplayNameOf($.model) ?? ''
			return $.evolve({ renameValue: raw.replace(SHORT_ID_SUFFIX, ''), renameOpen: true })
		},
		RequestedCloseRename: ($) => $.evolve({ renameOpen: false }),
		UpdatedRenameValue: ($, { value }) => $.evolve({ renameValue: value }),
		RequestedSaveRename: ($) => {
			const { hostId, renameValue } = $.model
			const closed = $.evolve({ renameOpen: false })
			return renameValue.trim() && hostId
				? closed.run(SaveHostAlias.make({ hostId, displayName: renameValue.trim() }))
				: closed
		},
	},
	subscriptions: ({ props, model }) => [
		Subscription.make('session', [props.sessionId], ([sessionId]) =>
			syncLiveQueryStream((q, { sessionsCollection }) =>
				q.from({ sessions: sessionsCollection }).where(({ sessions }) => eq(sessions.id, sessionId)),
			).pipe(
				Stream.map((read) =>
					WiredSessionHostControlMessage.ChangedSessionHost({ hostId: read.data?.[0]?.host_id || null }),
				),
			),
		),
		Subscription.make(
			'host-aliases',
			hostAliasesStream().pipe(
				Stream.map((result) =>
					WiredSessionHostControlMessage.ChangedHostAliases({ aliases: result.data ?? null }),
				),
			),
		),
		Subscription.make('online-host', [model.hostId], ([hostId]) =>
			syncLiveQueryStream((q, { onlineHostsCollection }) => {
				if (!hostId) {
					return undefined
				}
				return q
					.from({ hosts: onlineHostsCollection })
					.select(({ hosts }) => ({
						host_id: hosts.host_id,
						host_name: hosts.host_name,
					}))
					.where(({ hosts }) => eq(hosts.host_id, hostId))
			}).pipe(
				Stream.map((read) =>
					WiredSessionHostControlMessage.ChangedOnlineHostName({
						hostName: read.data?.[0]?.host_name || null,
					}),
				),
			),
		),
	],
	view: (h, model) => {
		const hostDisplayName = hostDisplayNameOf(model)
		const parent = h.span.class('inline-flex min-w-0 items-center gap-2')
		const badge =
			model.hostId && hostDisplayName
				? [
						WiredHostPressureBadge(h, {
							props: { hostId: model.hostId, hostName: hostDisplayName.replace(SHORT_ID_SUFFIX, '') },
						}),
					]
				: []
		return (
			HostRenameControl(h, {
				key: 'host-rename',
				parent,
				after: badge,
				hostDisplayName,
				renameOpen: model.renameOpen,
				renameValue: model.renameValue,
				onOpenRename: WiredSessionHostControlMessage.RequestedOpenRename(),
				onOpenChange: () => WiredSessionHostControlMessage.RequestedCloseRename(),
				onRenameValueChange: (value) => WiredSessionHostControlMessage.UpdatedRenameValue({ value }),
				onSaveRename: WiredSessionHostControlMessage.RequestedSaveRename(),
				class: h.props.className,
				triggerId: model.triggerId,
			}) ?? parent
		)
	},
})
