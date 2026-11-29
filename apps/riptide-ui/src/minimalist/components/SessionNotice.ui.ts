import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Session } from '@humanlayer/db/tables/sessions'
import {
	mostConstrainedUsageWindow,
	usageLimitsRelevantToModel,
	usageWindowLabel,
} from '@humanlayer/schemas/zod/host/usage-limits'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { Clock, Eye, Server, TriangleAlert } from 'lucide'

import { formatUsageReset } from '@/components/usage-limits/format-usage-reset'
import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { navigate } from '@/effect-ui/router.ui'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'
import { localHostIdStream, readLocalHostIdState } from '@/hooks/use-colocated.ui'
import { orgMembersStream, type OrgMembersState } from '@/hooks/useOrgMembers.ui'
import { memberNameIn } from '@/minimalist/lib/access.ui'
import { DAEMON_START_COMMAND, type HostView, hostViewsOf } from '@/minimalist/lib/data'
import { onlineHostsStream, resumeCheckStream, taskRowStream } from '@/minimalist/lib/data.ui'
import { formatAgo } from '@/minimalist/lib/format'
import { type HostClock, readHostClock } from '@/minimalist/lib/host-clock'
import { hostClockStream } from '@/minimalist/lib/host-clock.ui'
import { stopReason } from '@/minimalist/lib/status'

type TaskRead = Stream.Success<ReturnType<typeof taskRowStream>>
type HostsRead = Stream.Success<ReturnType<typeof onlineHostsStream>>
type Checked = Stream.Success<ReturnType<typeof resumeCheckStream>>

const SessionNoticeProps = Schema.Struct({
	session: opaque<Session>(),
	host: Schema.NullOr(opaque<HostView>()),
	taskId: Schema.NullOr(Schema.String),
})

// The parent shows this as a toast.
export const SessionNoticeEvents = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })

const SessionNoticeMessage = UiSchema.TaggedEnum({
	ChangedTask: { read: opaque<TaskRead>() },
	ChangedHosts: { read: opaque<HostsRead>() },
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedClock: { clock: opaque<HostClock>() },
	ChangedChecked: { checked: opaque<Checked>() },
	ChangedLocalHostId: { localHostId: Schema.NullOr(Schema.String) },
	ClickedCopy: { text: Schema.String, done: Schema.String, failure: Schema.String },
	CompletedCopy: { toast: Schema.String },
	ClickedContinue: { hostId: Schema.String },
})

// `useCopy()`: copy the text, then say in a toast how it went.
const CopyCommand = Command.make(
	'app/minimalist/CopyNoticeCommand',
	{ args: { text: Schema.String, done: Schema.String, failure: Schema.String } },
	({ text, done, failure }) =>
		Effect.tryPromise(() => navigator.clipboard.writeText(text)).pipe(
			Effect.match({
				onSuccess: () => SessionNoticeMessage.CompletedCopy({ toast: done }),
				onFailure: () => SessionNoticeMessage.CompletedCopy({ toast: failure }),
			}),
		),
)

const ContinueOnHost = Command.make(
	'app/minimalist/ContinueOnHost',
	{ args: { taskId: Schema.String, hostId: Schema.String } },
	({ taskId, hostId }) =>
		navigate({ to: '/', search: { task: taskId, host: hostId } }).pipe(Effect.as(Component.noop)),
)

/**
 * Why the agent isn't working, in one block above the composer: the host is gone, the usage limit hit, or the session
 * stopped short and what restarts it. A toast to show comes back as `RequestedToast`.
 *   SessionNotice(h, { props: { session, host, taskId }, onEmit: { RequestedToast: ({ text }) => ... } })
 */
export const SessionNotice = Html.component({
	name: 'SessionNotice',
	props: SessionNoticeProps,
	model: Schema.Struct({
		task: opaque<TaskRead>(),
		hosts: opaque<HostsRead>(),
		userId: Schema.NullOr(Schema.String),
		clock: opaque<HostClock>(),
		checked: opaque<Checked>(),
		localHostId: Schema.NullOr(Schema.String),
	}),
	message: SessionNoticeMessage,
	events: SessionNoticeEvents,
	restore: false,
}).make({
	init: () => ({
		task: noLiveQueryRead(),
		hosts: noLiveQueryRead(),
		userId: null,
		clock: readHostClock(),
		checked: undefined,
		localHostId: readLocalHostIdState().localHostId,
	}),
	update: {
		ChangedTask: ($, { read }) => $.evolve({ task: read }),
		ChangedHosts: ($, { read }) => $.evolve({ hosts: read }),
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedClock: ($, { clock }) => $.evolve({ clock }),
		ChangedChecked: ($, { checked }) => $.evolve({ checked }),
		ChangedLocalHostId: ($, { localHostId }) => $.evolve({ localHostId }),
		ClickedCopy: ($, { text, done, failure }) => $.run(CopyCommand.make({ text, done, failure })),
		CompletedCopy: ($, { toast }) => $.emit(SessionNoticeEvents.RequestedToast({ text: toast })),
		ClickedContinue: ($, { hostId }) =>
			$.props.taskId ? $.run(ContinueOnHost.make({ taskId: $.props.taskId, hostId })) : $.model,
	},
	subscriptions: ({ props, model }) => [
		Subscription.make('task', [props.taskId], ([taskId]) =>
			taskRowStream(taskId).pipe(Stream.map((read) => SessionNoticeMessage.ChangedTask({ read }))),
		),
		Subscription.make(
			'hosts',
			onlineHostsStream().pipe(Stream.map((read) => SessionNoticeMessage.ChangedHosts({ read }))),
		),
		Subscription.make(
			'user',
			browserAuthStream().pipe(
				Stream.map((auth) => SessionNoticeMessage.ChangedUserId({ userId: auth.user?.id ?? null })),
			),
		),
		Subscription.make(
			'host-clock',
			hostClockStream().pipe(Stream.map((clock) => SessionNoticeMessage.ChangedClock({ clock }))),
		),
		Subscription.make('resume-check', [model.clock.resumedAt], ([resumedAt]) =>
			resumeCheckStream(resumedAt).pipe(
				Stream.map((checked) => SessionNoticeMessage.ChangedChecked({ checked })),
			),
		),
		Subscription.make(
			'local-host-id',
			localHostIdStream().pipe(
				Stream.map((localHostId) => SessionNoticeMessage.ChangedLocalHostId({ localHostId })),
			),
		),
	],
	view: (h, model) => {
		const { session, host, taskId } = h.props
		const hostName = host?.name ?? 'The host'
		const task = model.task.data?.[0]
		const hosts = hostViewsOf(
			model.hosts.data ?? [],
			model.userId ?? undefined,
			model.clock,
			model.checked,
			model.localHostId,
		)
		// A project task can pick up on another host from its pushed branch; a directory task can't leave its host.
		const other = task?.workspace_id ? hosts.find((entry) => entry.online) : undefined
		if (host && !host.online && session.status !== 'draft') {
			return h.div
				.class('notice')
				.attrs({ role: 'status' })
				.children(
					Icon(h, 'Server', Server, { class: 'i sm', strokeWidth: 1.6 }),
					h.div.class('body').children(
						h.b.children(`${hostName} is offline`),
						h.div
							.class('d')
							.children(
								`This session runs on ${hostName}, last seen ${formatAgo(host.lastSeen)}. Start the daemon there to keep going${
									other
										? `, or continue in a new session on ${other.name}. It picks up the task's branch as last pushed.`
										: '.'
								}`,
							),
						h.div.class('acts').children(
							h.button
								.attrs({ type: 'button', title: DAEMON_START_COMMAND })
								.class('btn')
								.on(
									'click',
									SessionNoticeMessage.ClickedCopy({
										text: DAEMON_START_COMMAND,
										done: `Start command copied. Run it on ${hostName}.`,
										failure: `Could not copy the command. Run ${DAEMON_START_COMMAND} on ${hostName}.`,
									}),
								)
								.children('Copy start command'),
							taskId && other
								? [
										h.span.class('sp'),
										h.button
											.attrs({ type: 'button' })
											.class('btn primary')
											.on(
												'click',
												SessionNoticeMessage.ClickedContinue({ hostId: other.host.host_id }),
											)
											.children(`Continue on ${other.name}`),
									]
								: null,
						),
					),
				)
		}
		const stopped = stopReason(session, host?.name ?? 'the host')
		if (stopped) {
			const { command } = stopped
			return h.div
				.class('notice fail')
				.attrs({ role: 'status' })
				.children(
					Icon(h, 'TriangleAlert', TriangleAlert, { class: 'i sm', strokeWidth: 1.6 }),
					h.div.class('body').children(
						h.b.children(stopped.title),
						h.div.class('d').children(stopped.detail),
						stopped.error ? h.pre.class('log').children(stopped.error) : null,
						command
							? h.div.class('acts').children(
									h.button
										.attrs({ type: 'button', title: command })
										.class('btn')
										.on(
											'click',
											SessionNoticeMessage.ClickedCopy({
												text: command,
												done: `Sign-in command copied. Run it on ${hostName}.`,
												failure: `Could not copy the command. Run ${command} on ${hostName}.`,
											}),
										)
										.children('Copy sign-in command'),
								)
							: null,
					),
				)
		}
		if (session.status !== 'waiting_for_usage_limit') {
			return h.text('')
		}
		const limits = usageLimitsRelevantToModel(host?.host.coding_agent_usage_limits?.claude, session.model)
		const worst = mostConstrainedUsageWindow(limits)
		const reset = formatUsageReset(worst?.window.resets_at)
		return h.div
			.class('notice warn')
			.attrs({ role: 'status' })
			.children(
				Icon(h, 'Clock', Clock, { class: 'i sm', strokeWidth: 1.6 }),
				h.div
					.class('body')
					.children(
						h.b.children(`Claude usage limit reached${host ? ` on ${host.name}` : ''}`),
						h.div
							.class('d')
							.children(
								reset && worst
									? `The ${usageWindowLabel(worst.id)} limit resets at ${reset}. The session continues then, and messages you send now wait until it does.`
									: 'The session continues when the limit resets. Messages you send now wait until then.',
							),
					),
			)
	},
})

const ReadOnlyNoticeMessage = UiSchema.TaggedEnum({ ChangedMembers: { members: opaque<OrgMembersState>() } })

/**
 * Stands in for the composer in someone else's session: who can prompt, whether the agent waits on them, and how to
 * get a turn.
 *   ReadOnlyNotice(h, { props: { session, waiting } })
 */
export const ReadOnlyNotice = Html.component({
	name: 'ReadOnlyNotice',
	props: Schema.Struct({ session: opaque<Session>(), waiting: Schema.Boolean }),
	model: Schema.Struct({ members: opaque<OrgMembersState>() }),
	message: ReadOnlyNoticeMessage,
	restore: false,
}).make({
	init: () => ({ members: { membersMap: new Map(), isLoading: true } }),
	update: { ChangedMembers: ($, { members }) => $.evolve({ members }) },
	subscriptions: () => [
		Subscription.make(
			'org-members',
			orgMembersStream().pipe(Stream.map((members) => ReadOnlyNoticeMessage.ChangedMembers({ members }))),
		),
	],
	view: (h, model) => {
		const { session, waiting } = h.props
		const owner = memberNameIn(model.members.membersMap)(session.created_by)
		return h.div
			.class('notice')
			.attrs({ role: 'status' })
			.children(
				Icon(h, 'Eye', Eye, { class: 'i sm', strokeWidth: 1.6 }),
				h.div
					.class('body')
					.children(
						h.b.children(
							waiting
								? `The agent is waiting on ${owner} to answer`
								: `Only ${owner} can prompt this session`,
						),
						h.div
							.class('d')
							.children(`You can read along here. To send messages, ask ${owner} to let you prompt.`),
					),
			)
	},
})
