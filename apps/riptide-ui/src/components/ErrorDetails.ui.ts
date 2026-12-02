import { Command, Component, UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Option, Schema } from 'effect'
import { Check, Copy } from 'lucide'
import { toast } from 'sonner'

/**
 * Formats error information into a structured string for copying.
 */
const ErrorDisplay = Schema.instanceOf(Error)

export const parseErrorDisplay = (error: unknown) => {
	const nativeError = Option.getOrUndefined(Schema.decodeUnknownOption(ErrorDisplay)(error))
	if (nativeError) return { name: nativeError.name, message: nativeError.message, stack: nativeError.stack }

	const message = Option.getOrUndefined(Schema.decodeUnknownOption(Schema.String)(error))
	return message
		? { name: 'Error', message, stack: undefined }
		: { name: 'Error', message: 'Unknown error', stack: undefined }
}

export function formatErrorForCopy(
	error: ReturnType<typeof parseErrorDisplay>,
	componentStack?: string | null,
): string {
	const lines: string[] = []

	lines.push(`Error: ${error.name}`)
	lines.push(`Message: ${error.message}`)
	if (error.stack) {
		lines.push('')
		lines.push('Stack Trace:')
		lines.push(error.stack)
	}

	if (componentStack) {
		lines.push('')
		lines.push('Component Stack:')
		lines.push(componentStack)
	}

	return lines.join('\n')
}

const RESET_COPIED_DELAY = '2 seconds'

export const ErrorDetailsProps = Schema.Struct({
	error: opaque<unknown>(),
	componentStack: Schema.optional(Schema.NullOr(Schema.String)),
})

const ErrorDetailsMessage = UiSchema.TaggedEnum({
	ClickedCopy: {},
	CompletedWaitBeforeResettingCopied: {},
})

// What `useCopyToClipboard` does without `navigator.clipboard`, or when it rejects.
const copyWithTextarea = (text: string) => {
	const textarea = document.createElement('textarea')
	textarea.value = text
	document.body.appendChild(textarea)
	textarea.select()
	document.execCommand('copy')
	document.body.removeChild(textarea)
}

const CopyErrorDetails = Command.make(
	'app/error-details/CopyErrorDetails',
	{ args: { content: Schema.String } },
	({ content }) =>
		Effect.tryPromise(() => {
			if (navigator.clipboard?.writeText === undefined) {
				return Promise.reject(new Error('writeText not supported'))
			}
			return navigator.clipboard.writeText(content)
		}).pipe(
			Effect.catchCause(() => Effect.sync(() => copyWithTextarea(content))),
			Effect.andThen(
				Effect.sync(() => {
					toast.success('Copied error details to clipboard')
				}),
			),
			Effect.as(Component.noop),
		),
)

const WaitBeforeResettingCopied = Command.make('app/error-details/WaitBeforeResettingCopied', {}, () =>
	Effect.sleep(RESET_COPIED_DELAY).pipe(Effect.as(ErrorDetailsMessage.CompletedWaitBeforeResettingCopied())),
)

// Expandable error details with a copy button: the error name, message, stack trace and component stack in separate sections.
export const ErrorDetails = Html.component({
	name: 'ErrorDetails',
	props: ErrorDetailsProps,
	model: Schema.Struct({ copied: Schema.Boolean }),
	message: ErrorDetailsMessage,
}).make({
	init: () => ({ copied: false }),
	update: {
		ClickedCopy: ($) =>
			$.evolve({ copied: true })
				.run(
					CopyErrorDetails.make({
						content: formatErrorForCopy(parseErrorDisplay($.props.error), $.props.componentStack),
					}),
				)
				.run(WaitBeforeResettingCopied.make()),
		CompletedWaitBeforeResettingCopied: ($) => $.evolve({ copied: false }),
	},
	view: (h, model) => {
		const { error, componentStack } = h.props
		if (!error) {
			return View.text('')
		}
		const errorDisplay = parseErrorDisplay(error)
		return h.details.class('mt-6 text-left w-full max-w-2xl').children(
			h.summary
				.class('cursor-pointer font-mono text-sm text-muted-foreground hover:text-foreground transition-colors')
				.children('Show Error Details'),
			h.div.class('mt-4 relative').children(
				Button(h, { variant: 'ghost', size: 'sm', class: 'absolute top-2 right-2 h-7 gap-1.5 text-xs' })
					.on('click', () => ErrorDetailsMessage.ClickedCopy())
					.children(
						model.copied
							? [Icon(h, 'Check', Check, { class: 'h-3 w-3 text-success' }), 'Copied']
							: [Icon(h, 'Copy', Copy, { class: 'h-3 w-3' }), 'Copy Error Details'],
					),
				h.div
					.class('bg-muted p-4 rounded overflow-auto text-xs font-mono space-y-4 pt-10')
					.children(
						h.div.children(
							h.div.class('text-muted-foreground mb-1').children('Error'),
							h.div.class('text-destructive').children(errorDisplay.name),
						),
						h.div.children(
							h.div.class('text-muted-foreground mb-1').children('Message'),
							h.div.children(errorDisplay.message),
						),
						errorDisplay.stack
							? h.div.children(
									h.div.class('text-muted-foreground mb-1').children('Stack Trace'),
									h.pre.class('whitespace-pre-wrap break-all').children(errorDisplay.stack),
								)
							: undefined,
						componentStack
							? h.div.children(
									h.div.class('text-muted-foreground mb-1').children('Component Stack'),
									h.pre.class('whitespace-pre-wrap break-all').children(componentStack),
								)
							: undefined,
					),
			),
		)
	},
})
