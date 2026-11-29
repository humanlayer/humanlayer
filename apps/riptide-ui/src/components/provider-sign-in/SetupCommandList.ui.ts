import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Effect, Schema } from 'effect'
import { Copy } from 'lucide'
import { toast } from 'sonner'

export const SetupCommandListProps = Schema.Struct({ commands: Schema.Array(Schema.String) })

const SetupCommandListMessage = UiSchema.TaggedEnum({ ClickedCopyCommand: { command: Schema.String } })

// What `useCopyToClipboard` does without `navigator.clipboard`, or when it rejects.
const copyWithTextarea = (text: string) => {
	const textarea = document.createElement('textarea')
	textarea.value = text
	document.body.appendChild(textarea)
	textarea.select()
	document.execCommand('copy')
	document.body.removeChild(textarea)
}

const CopyCommand = Command.make(
	'app/provider-sign-in/CopyCommand',
	{ args: { command: Schema.String } },
	({ command }) =>
		Effect.sync(() => {
			toast.success('Copied to clipboard')
		}).pipe(
			Effect.andThen(
				Effect.tryPromise(() => {
					if (navigator.clipboard?.writeText === undefined) {
						return Promise.reject(new Error('writeText not supported'))
					}
					return navigator.clipboard.writeText(command)
				}),
			),
			Effect.catchCause(() => Effect.sync(() => copyWithTextarea(command))),
			Effect.as(Component.noop),
		),
)

export const SetupCommandList = Html.component({
	name: 'SetupCommandList',
	props: SetupCommandListProps,
	model: Schema.Struct({}),
	message: SetupCommandListMessage,
}).make({
	init: () => ({}),
	update: {
		ClickedCopyCommand: ($, { command }) => $.run(CopyCommand.make({ command })),
	},
	view: (h) =>
		h.div.class('space-y-2').children(
			h.props.commands.map((command) =>
				h.div
					.key(command)
					.class(
						'group relative flex items-center gap-2 border border-border bg-muted/50 p-3 font-mono text-xs',
					)
					.children(
						h.span.class('select-none text-muted-foreground').children('$'),
						h.code.class('break-all text-foreground').children(command),
						Button(h, {
							variant: 'ghost',
							size: 'icon',
							class: 'absolute right-2 top-2 h-6 w-6 opacity-0 transition-opacity group-hover:opacity-100',
						})
							.attr('aria-label', `Copy ${command}`)
							.on('click', () => SetupCommandListMessage.ClickedCopyCommand({ command }))
							.children(Icon(h, 'Copy', Copy, { class: 'h-3.5 w-3.5' })),
					),
			),
		),
})
