import { Component, Mount, type View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from '@humanlayer/ui/components/card.ui'
import { ChartEmptyState, ChartLoadingState } from '@humanlayer/ui/components/charts/chart-states.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import * as Sentry from '@sentry/react'
import { format } from 'date-fns'
import { Effect, Schema } from 'effect'
import { z } from 'zod'

import { ChartInfoPopover } from './ChartInfoPopover.ui'
import { parseLocalDay } from './clientBuckets'

/**
 * Explicit chart size for the metric cards. Both dimensions are set on
 * purpose: ChartContainer's base classes are `flex aspect-video
 * justify-center`, so with only a height the aspect ratio would derive a
 * narrow width and centre it, leaving the chart adrift in a wide card — and
 * with only `w-full` a full-width card would be ~9/16 of the page tall.
 *
 * `aspect-auto` is load-bearing: even overridden by w-full/h-*, the
 * aspect-video ratio still defines the element's INTRINSIC min-content
 * width (16/9 × height ≈ 533px), which any auto-sized ancestor track or
 * min-width:auto flex item will refuse to shrink below — on a phone that
 * pushes the whole card past the viewport.
 */
export const CHART_SIZE = 'aspect-auto w-full h-[300px]'

const errorCodeSchema = z.object({
	code: z.union([z.string(), z.number()]).transform((code) => `${code}`),
})

export const parseErrorCode = (error: unknown): string => errorCodeSchema.safeParse(error).data?.code ?? 'unknown'

// What `MetricCardSentryErrorCapture` did: report the error once when the error card appears.
// Put it on the error card with `.onMount(CaptureMetricCardError({ error, component, errorCode }))`.
export const CaptureMetricCardError = Mount.make(
	'cloud/metrics/CaptureMetricCardError',
	{ args: { error: opaque<unknown>(), component: Schema.String, errorCode: Schema.String } },
	(_node: HTMLElement, { error, component, errorCode }) =>
		Effect.sync(() => {
			Sentry.captureException(error, { tags: { component, error_code: errorCode } })
		}).pipe(Effect.as(Component.noop)),
)

// The shared shell of every Advanced Metrics card: title and info popover, question and date-range caption, and the
// error, loading and empty states. `MetricCardShell(h, { title, infoNotes, question, sentryComponent, error, isLoading,
// isEmpty, startDate?, endDate?, captionSuffix?, class?, headerAction?, preChart?, children, key? })`.
// `key` is the info popover's owner key; it defaults to `sentryComponent`, so give one when a view draws two cards of one kind.
export const MetricCardShell = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly class?: string | undefined
		readonly title: string
		readonly infoNotes: ReadonlyArray<string>
		readonly question: string
		readonly captionSuffix?: string | undefined
		readonly startDate?: string | undefined
		readonly endDate?: string | undefined
		readonly sentryComponent: string
		readonly error: unknown
		readonly isLoading: boolean
		readonly isEmpty: boolean
		readonly headerAction?: View.Input<Msg, never> | undefined
		readonly preChart?: View.Input<Msg, never> | undefined
		readonly children: View.Input<Msg, never>
		readonly key?: string | undefined
	},
) => {
	if (input.error) {
		const errorCode = parseErrorCode(input.error)
		return Card(h, { class: cn('p-4', input.class) })
			.key(`${input.sentryComponent}:${errorCode}`)
			.onMount(
				CaptureMetricCardError({
					error: input.error,
					component: input.sentryComponent,
					errorCode,
				}),
			)
			.children(
				CardHeader(h).children(
					CardTitle(h).children(input.title),
					CardDescription(h).children('Unable to load'),
				),
				CardContent(h).children(
					h.p
						.class('text-muted-foreground')
						.children('Something went wrong loading this chart. Please try again later.'),
				),
			)
	}

	const start = input.startDate ? parseLocalDay(input.startDate) : null
	const end = input.endDate ? parseLocalDay(input.endDate) : null
	const range = start && end ? `${format(start, 'MMM do')} - ${format(end, 'MMM do')}` : null

	let body: View.Input<Msg, never> = input.children
	if (input.isEmpty) {
		body = ChartEmptyState(h)
	} else if (input.isLoading) {
		body = ChartLoadingState(h)
	}

	return Card(h, { class: cn('p-4', input.class) }).children(
		CardHeader(h, { class: 'max-sm:grid-cols-1!' }).children(
			ChartInfoPopover(h, {
				key: input.key ?? input.sentryComponent,
				parent: h.div.class('flex items-center gap-2').children(CardTitle(h).children(input.title)),
				notes: input.infoNotes,
			}),
			input.headerAction
				? CardAction(h, {
						class: 'max-sm:col-start-1 max-sm:row-start-3 max-sm:row-span-1 max-sm:justify-self-start max-sm:pt-2',
					}).children(input.headerAction)
				: undefined,
			CardDescription(h).children(input.question, ' ', range ?? 'Loading...', input.captionSuffix),
		),
		CardContent(h).children(input.preChart, body),
	)
}
