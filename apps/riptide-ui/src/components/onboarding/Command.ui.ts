import { Command as UiCommand, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Effect, Schema } from 'effect'
import { Copy, Play, Terminal } from 'lucide'
import { toast } from 'sonner'

// The terminal's chunk loads the first time a repair command is run, as the React `lazy` did.
const LazyTerminalPanel = Component.lazy('OnboardingTerminalPanel', () =>
	import('@/components/Terminal/TerminalPanel.ui').then((module) => module.TerminalPanel),
)

export const CommandProps = Schema.Struct({
	/** The shell command: the React component's `children`. */
	command: Schema.String,
})

const CommandMessage = UiSchema.TaggedEnum({
	ClickedCopy: {},
	ClickedRun: {},
	RequestedOpenTerminal: {},
	RequestedCloseTerminal: {},
})

const CopyCommand = UiCommand.make('app/onboarding/CopyCommand', { args: { command: Schema.String } }, ({ command }) =>
	Effect.tryPromise(() => navigator.clipboard.writeText(command)).pipe(
		Effect.andThen(Effect.sync(() => toast.success('Command copied'))),
		Effect.ignore,
		Effect.as(Component.noop),
	),
)

/** A command the user can copy, or run in an embedded terminal opened under it. Call: `Command(h, { props: { command } })`. */
export const Command = Html.component({
	name: 'OnboardingCommand',
	props: CommandProps,
	model: Schema.Struct({ terminalOpen: Schema.Boolean }),
	message: CommandMessage,
}).make({
	init: () => ({ terminalOpen: false }),
	update: {
		ClickedCopy: ($) => $.run(CopyCommand.make({ command: $.props.command })),
		ClickedRun: ($) => $.evolve({ terminalOpen: true }),
		RequestedOpenTerminal: ($) => $.evolve({ terminalOpen: true }),
		RequestedCloseTerminal: ($) => $.evolve({ terminalOpen: false }),
	},
	view: (h, model) => {
		const { command } = h.props
		const storageKey = `onboarding-repair-${command.replaceAll(/[^a-z0-9]+/gi, '-').toLowerCase()}`
		return h.div.class('space-y-2').children(
			h.p
				.class('flex items-center gap-1.5 text-xs font-medium text-foreground')
				.children(Icon(h, 'Terminal', Terminal, { class: 'size-3.5' }), ' Run this command to fix it'),
			h.div.class('flex items-center gap-2 bg-muted/60 px-3 py-2 font-mono text-xs').children(
				h.code.class('min-w-0 flex-1 overflow-x-auto').children(command),
				Button(h, { type: 'button', variant: 'ghost', size: 'sm' })
					.on('click', CommandMessage.ClickedCopy())
					.children(Icon(h, 'Copy', Copy, { class: 'size-3.5' }), ' Copy'),
				Button(h, { type: 'button', variant: 'ghost', size: 'sm' })
					.on('click', CommandMessage.ClickedRun())
					.children(Icon(h, 'Play', Play, { class: 'size-3.5' }), ' Run'),
			),
			model.terminalOpen
				? LazyTerminalPanel(h, {
						props: {
							storageKey,
							workingDirectory: '~',
							initialInput: `${command}\n`,
							embedded: true,
							fillHeight: false,
							isOpen: true,
						},
						onEmit: {
							RequestedClose: () => CommandMessage.RequestedCloseTerminal(),
							RequestedOpen: () => CommandMessage.RequestedOpenTerminal(),
						},
						fallback: () => h.p.class('p-3 text-xs text-muted-foreground').children('Opening terminal...'),
					})
				: null,
		)
	},
})
