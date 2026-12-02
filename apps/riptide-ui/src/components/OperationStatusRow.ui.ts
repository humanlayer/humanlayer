import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { MarkdownRenderer } from '@humanlayer/ui/components/markdown-renderer.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Effect, Schema } from 'effect'
import { Check, Clock, SkipForward, X } from 'lucide'

import { openExternal } from '@/lib/url-opener'

export type OperationStatus = 'pending' | 'running' | 'success' | 'error' | 'skipped'

const OperationStatusRowMessage = UiSchema.TaggedEnum({
	ClickedRetry: {},
	ClickedSkip: {},
	ClickedResolutionHint: { url: Schema.String },
})

export const OperationStatusRowProps = Schema.Struct({
	name: Schema.String,
	status: Schema.Literals(['pending', 'running', 'success', 'error', 'skipped']),
	errorMessage: Schema.optional(Schema.String),
	resolutionHint: Schema.optional(
		Schema.Struct({ text: Schema.String, url: Schema.String, anchorText: Schema.String }),
	),
	command: Schema.optional(Schema.String),
	// The React `onRetry` / `onSkip` being given: the button shows only then.
	canRetry: Schema.optional(Schema.Boolean),
	canSkip: Schema.optional(Schema.Boolean),
})

export const OperationStatusRowEvents = UiSchema.TaggedEnum({
	RequestedRetry: {},
	RequestedSkip: {},
})

const OpenResolutionHint = Command.make(
	'app/operation-status-row/OpenResolutionHint',
	{ args: { url: Schema.String } },
	({ url }) => Effect.tryPromise(() => openExternal(url)).pipe(Effect.ignore, Effect.as(Component.noop)),
)

// Draw it as `OperationStatusRow(h, { props: { name, status, errorMessage?, resolutionHint?, command?, canRetry?, canSkip? }, onEmit: { RequestedRetry: () => msg, RequestedSkip: () => msg } })`.
// Several rows in one view need a `key` each.
export const OperationStatusRow = Html.component({
	name: 'OperationStatusRow',
	props: OperationStatusRowProps,
	model: Schema.Struct({}),
	message: OperationStatusRowMessage,
	events: OperationStatusRowEvents,
}).make({
	init: ($) => $.set({}),
	update: {
		ClickedRetry: ($) => $.emit(OperationStatusRowEvents.RequestedRetry()),
		ClickedSkip: ($) => $.emit(OperationStatusRowEvents.RequestedSkip()),
		ClickedResolutionHint: ($, { url }) => $.run(OpenResolutionHint.make({ url })),
	},
	view: (h) => {
		const { name, status, errorMessage, resolutionHint, command, canRetry = false, canSkip = false } = h.props
		const isMuted = status === 'pending' || status === 'skipped'
		const displayName = status === 'skipped' ? `${name} (Skipped)` : name

		const statusIcons = {
			pending: () => Icon(h, 'Clock', Clock, { class: 'w-4 h-4 text-muted-foreground' }),
			running: () =>
				SyncGridAnimation(h, {
					variant: 'ring',
					synchronized: true,
					size: 'sm',
					class: 'text-[var(--terminal-success)]',
				}),
			success: () => Icon(h, 'Check', Check, { class: 'w-4 h-4 text-[var(--terminal-success)]' }),
			error: () => Icon(h, 'X', X, { class: 'w-4 h-4 text-destructive' }),
			skipped: () => Icon(h, 'SkipForward', SkipForward, { class: 'w-4 h-4 text-muted-foreground' }),
		}

		const retryButton = () =>
			Button(h, { type: 'button', variant: 'outline', size: 'sm' })
				.on('click', OperationStatusRowMessage.ClickedRetry())
				.children('Retry')
		const skipButton = () =>
			Button(h, { type: 'button', variant: 'secondary', size: 'sm' })
				.on('click', OperationStatusRowMessage.ClickedSkip())
				.children('Skip')

		const actions = () => {
			if (status === 'running' && canRetry) {
				return h.div.class('flex gap-2').children(retryButton())
			}
			if (status === 'error' && (canRetry || canSkip)) {
				return h.div.class('flex gap-2').children(canSkip && skipButton(), canRetry && retryButton())
			}
			return null
		}

		const manualCommand = (label: string) =>
			h.div
				.class('mt-2 ml-7')
				.children(
					h.p.class('text-sm text-muted-foreground mb-1').children(label),
					MarkdownRenderer(h, { props: { content: `\`\`\`bash\n${command}\n\`\`\`` } }),
				)

		return h.div.class('py-2').children(
			h.div
				.class('flex items-center justify-between')
				.children(
					h.div
						.class('flex items-center gap-3')
						.children(
							h.div
								.class('shrink-0 size-4 flex items-center justify-center')
								.children(statusIcons[status]()),
							h.span.class(isMuted ? 'text-muted-foreground' : '').children(displayName),
						),
					actions(),
				),
			status === 'error' && errorMessage
				? h.p.class('text-sm text-destructive mt-1 ml-7 break-words').children(errorMessage)
				: null,
			status === 'error' && resolutionHint
				? h.p.class('mt-1 ml-7 text-sm text-destructive').children(
						resolutionHint.text,
						' ',
						h.button
							.attr('type', 'button')
							.class('underline')
							.on('click', OperationStatusRowMessage.ClickedResolutionHint({ url: resolutionHint.url }))
							.children(resolutionHint.anchorText),
					)
				: null,
			status === 'error' && command ? manualCommand('Command to run manually:') : null,
			status === 'skipped' && command ? manualCommand('Skipped. Run manually:') : null,
		)
	},
})
