import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import * as Sentry from '@sentry/react'
import type { ErrorComponentProps } from '@tanstack/react-router'
import { Effect, Schema, Stream } from 'effect'
import { AlertCircle, RefreshCw } from 'lucide'

import { ErrorDetails } from '@/components/ErrorDetails.ui'
import { logger } from '@/lib/logger'

export const RouterErrorComponentProps = Schema.Struct({
	error: opaque<unknown>(),
	info: opaque<ErrorComponentProps['info']>(),
})

export const RouterErrorComponentEvents = UiSchema.TaggedEnum({ RequestedReset: {} })

const RouterErrorComponentMessage = UiSchema.TaggedEnum({ ClickedTryAgain: {} })

// The effect of the React component: it logs and reports the error when it is shown and again whenever `error` or `info` change.
const ReportRouterError = Mount.makeStream(
	'app/sentry/ReportRouterError',
	{ args: { error: opaque<unknown>(), info: opaque<ErrorComponentProps['info']>() } },
	(_node: HTMLElement, _args, changes) =>
		changes.pipe(
			Stream.tap(({ error, info }) =>
				Effect.sync(() => {
					logger.error('Router Error Boundary caught error:', error, info)

					Sentry.captureException(error, {
						contexts: {
							react: {
								componentStack: info?.componentStack,
							},
						},
						tags: {
							errorBoundary: true,
							errorBoundaryType: 'router',
						},
					})
				}),
			),
			Stream.drain,
		),
)

// Error component for TanStack Router's defaultErrorComponent. `RequestedReset` is the router's `reset`.
//   RouterErrorComponent(h, { props: { error, info }, onEmit: { RequestedReset: () => RequestedResetRoute() } })
export const RouterErrorComponent = Html.component({
	name: 'RouterErrorComponent',
	props: RouterErrorComponentProps,
	model: Schema.Struct({}),
	message: RouterErrorComponentMessage,
	events: RouterErrorComponentEvents,
}).make({
	init: () => ({}),
	update: {
		ClickedTryAgain: ($) => $.emit(RouterErrorComponentEvents.RequestedReset()),
	},
	view: (h) => {
		const { error, info } = h.props
		return h.div
			.class('flex flex-col items-center justify-center min-h-[50vh] p-8 text-center')
			.onMount(ReportRouterError({ error, info }).pipe(Mount.map(() => Component.noop)))
			.children(
				Icon(h, 'AlertCircle', AlertCircle, { class: 'w-16 h-16 text-red-500 mb-4' }),
				h.h1.class('text-2xl font-bold mb-2').children('Something went wrong'),
				h.p
					.class('text-muted-foreground mb-6 max-w-md')
					.children(
						"An unexpected error occurred. The error has been reported and we'll investigate the issue.",
					),
				Button(h, { class: 'gap-2' })
					.on('click', () => RouterErrorComponentMessage.ClickedTryAgain())
					.children(Icon(h, 'RefreshCw', RefreshCw, { class: 'w-4 h-4' }), 'Try Again'),
				ErrorDetails(h, { props: { error, componentStack: info?.componentStack } }),
			)
	},
})
