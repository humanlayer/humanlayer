import { Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@humanlayer/ui/components/dialog.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema, Stream } from 'effect'
import { Bug } from 'lucide'

import { apiQueryStream } from '@/effect-ui/query.ui'
import { riptideApiOrigin } from '@/orpc/client'

export const ENV_VARS = {
	VITE_PUBLIC_RIPTIDE_API_ORIGIN: riptideApiOrigin,
	VITE_PUBLIC_WORKOS_CLIENT_ID: import.meta.env.VITE_PUBLIC_WORKOS_CLIENT_ID,
	VITE_PUBLIC_SENTRY_DSN: import.meta.env.VITE_PUBLIC_SENTRY_DSN,
	VITE_PUBLIC_SYNC_ORIGIN: import.meta.env.VITE_PUBLIC_SYNC_ORIGIN,
	VITE_PUBLIC_POSTHOG_KEY: import.meta.env.VITE_PUBLIC_POSTHOG_KEY,
	VITE_PUBLIC_BUILD_TYPE: import.meta.env.VITE_PUBLIC_BUILD_TYPE,
	VITE_PUBLIC_BUILD_VERSION: import.meta.env.VITE_PUBLIC_BUILD_VERSION,
	DEV: import.meta.env.DEV,
	MODE: import.meta.env.MODE,
	PROD: import.meta.env.PROD,
	BASE_URL: import.meta.env.BASE_URL,
}

// `useQuery(queryClient.auth.user.info.queryOptions({ enabled: isOpen }))`.
const userInfoStream = (enabled: boolean) =>
	apiQueryStream((api) => api.queryClient.auth.user.info.queryOptions({ enabled }))

type UserInfoResult = Stream.Success<ReturnType<typeof userInfoStream>>

const DebugInfoModalMessage = UiSchema.TaggedEnum({
	RequestedOpenDebugInfo: {},
	RequestedCloseDebugInfo: {},
	ChangedUserInfo: { result: opaque<UserInfoResult>() },
})

const DebugInfoRow = <Msg, C extends View.Children<Msg>>(
	h: Html.H<Msg>,
	input: { readonly label: string; readonly valueTitle?: string | undefined; readonly children: C },
) =>
	h.div
		.class('flex justify-between gap-4')
		.children(
			h.span.class('text-muted-foreground shrink-0').children(input.label),
			h.span.attrs({ title: input.valueTitle }).class('text-foreground truncate').children(input.children),
		)

const userInfoContent = <Msg>(h: Html.H<Msg>, result: UserInfoResult | undefined) => {
	if (result?.isLoading === true) {
		return [h.p.class('text-muted-foreground').children('Loading…')]
	}
	if (result?.error) {
		return [h.p.class('text-destructive').children(`Error: ${result.error.message}`)]
	}
	if (result?.data) {
		return [
			DebugInfoRow(h, { label: 'userId:', children: [result.data.userId] }).key('userId'),
			DebugInfoRow(h, { label: 'workosOrganizationId:', children: [result.data.workosOrganizationId] }).key(
				'workosOrganizationId',
			),
			DebugInfoRow(h, { label: 'organizationId:', children: [result.data.organizationId] }).key('organizationId'),
		]
	}
	return [h.p.class('text-muted-foreground').children('No data')]
}

const envValueContent = <Msg>(h: Html.H<Msg>, value: string | boolean | undefined) => {
	if (value === undefined) {
		return [h.span.class('text-muted-foreground/50').children('undefined')]
	}
	if (value === '') {
		return [h.span.class('text-muted-foreground/50').children('(empty)')]
	}
	return [String(value)]
}

// A bug button that opens a dialog with the signed-in user's ids and the build's environment variables.
// Draw it as `DebugInfoModal(h, { props: {} })`. The root is a `display: contents` element, because the React version
// drew its trigger and its dialog as two siblings and a view returns one node.
export const DebugInfoModal = Html.component({
	name: 'DebugInfoModal',
	props: Schema.Struct({}),
	model: Schema.Struct({ open: Schema.Boolean, userInfo: Schema.UndefinedOr(opaque<UserInfoResult>()) }),
	message: DebugInfoModalMessage,
}).make({
	init: () => ({ open: false, userInfo: undefined }),
	update: {
		RequestedOpenDebugInfo: ($) => $.evolve({ open: true }),
		RequestedCloseDebugInfo: ($) => $.evolve({ open: false }),
		ChangedUserInfo: ($, { result }) => $.evolve({ userInfo: result }),
	},
	subscriptions: ({ model }) => [
		Subscription.make('user-info', [model.open], ([open]) =>
			userInfoStream(open).pipe(Stream.map((result) => DebugInfoModalMessage.ChangedUserInfo({ result }))),
		),
	],
	view: (h, model) =>
		Dialog(h, {
			props: { open: model.open },
			onEmit: {
				RequestedOpen: () => DebugInfoModalMessage.RequestedOpenDebugInfo(),
				RequestedClose: () => DebugInfoModalMessage.RequestedCloseDebugInfo(),
			},
			view: (dialog) =>
				h.div.class('contents').children(
					DialogContent(h, dialog, {
						class: 'max-w-2xl max-h-[80vh] overflow-y-auto',
						// Radix put role="dialog" on the content element, which holds focus on open.
						attrs: { role: 'dialog' },
						children: [
							DialogHeader(h).children(DialogTitle(h, dialog).children('Debug Information')),
							h.div.class('space-y-6').children(
								h.section.children(
									h.h3
										.class('text-sm font-semibold mb-2 text-muted-foreground')
										.children('User Info'),
									h.div
										.class('bg-muted/50 rounded-md p-3 font-mono text-xs space-y-1')
										.children(userInfoContent(h, model.userInfo)),
								),
								h.section.children(
									h.h3
										.class('text-sm font-semibold mb-2 text-muted-foreground')
										.children('Environment Variables'),
									h.div.class('bg-muted/50 rounded-md p-3 font-mono text-xs space-y-1').children(
										Object.entries(ENV_VARS).map(([key, value]) =>
											DebugInfoRow(h, {
												label: `${key}:`,
												valueTitle: String(value ?? 'undefined'),
												children: envValueContent(h, value),
											}).key(key),
										),
									),
								),
							),
						],
					}),
					DialogTrigger(
						dialog,
						h.button
							.attrs({ type: 'button', 'aria-label': 'Open debug information' })
							.class(
								' cursor-pointer px-1.5 py-0.5 text-xs font-mono border border-border bg-background text-foreground hover:bg-accent/10 transition-colors focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:outline-none',
							),
					).children(Icon(h, 'Bug', Bug, { class: 'w-3 h-3' })),
				),
		}),
})
