import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema } from 'effect'
import { ExternalLink, Link2, RefreshCw } from 'lucide'

type Connect = () => Promise<void>

export const IntegrationCTAProps = Schema.Struct({
	name: Schema.String,
	needsReauth: Schema.Boolean,
	isAdmin: Schema.Boolean,
	// Undefined when the build has no cloud origin; RequestedOpenSettings then says so.
	settingsUrl: Schema.optional(Schema.String),
	// The caller's connect, awaited: its rejection shows the failure text. Absent: no connect button.
	onConnect: Schema.optional(opaque<Connect>()),
})

// The anchor's click is always prevented, as the React callers' `onOpenExternal` did: the parent opens the URL.
export const IntegrationCTAEvents = UiSchema.TaggedEnum({ RequestedOpenSettings: {} })

const IntegrationCTAMessage = UiSchema.TaggedEnum({
	ClickedConnect: {},
	ClickedOpenSettings: {},
	SucceededConnect: {},
	FailedConnect: { message: Schema.String },
})

const ConnectIntegration = Command.make(
	'app/integration-cta/ConnectIntegration',
	{ args: { onConnect: opaque<Connect>(), failureMessage: Schema.String } },
	({ onConnect, failureMessage }) =>
		Effect.tryPromise(() => onConnect()).pipe(
			Effect.match({
				onSuccess: () => IntegrationCTAMessage.SucceededConnect(),
				onFailure: () => IntegrationCTAMessage.FailedConnect({ message: failureMessage }),
			}),
		),
)

export const IntegrationCTA = Html.component({
	name: 'IntegrationCTA',
	props: IntegrationCTAProps,
	model: Schema.Struct({ isPending: Schema.Boolean, error: Schema.NullOr(Schema.String) }),
	message: IntegrationCTAMessage,
	events: IntegrationCTAEvents,
}).make({
	init: () => ({ isPending: false, error: null }),
	update: {
		ClickedConnect: ($) => {
			const { onConnect, name, needsReauth } = $.props
			if (onConnect === undefined || $.model.isPending) {
				return $.model
			}
			const action = needsReauth ? 'Reconnect' : 'Connect'
			return $.evolve({ error: null, isPending: true }).run(
				ConnectIntegration.make({
					onConnect,
					failureMessage: `Unable to ${action.toLowerCase()} ${name}. Open settings to try again.`,
				}),
			)
		},
		ClickedOpenSettings: ($) => $.emit(IntegrationCTAEvents.RequestedOpenSettings()),
		SucceededConnect: ($) => $.evolve({ isPending: false }),
		FailedConnect: ($, { message }) => $.evolve({ error: message, isPending: false }),
	},
	view: (h, model) => {
		const { name, needsReauth, isAdmin, settingsUrl, onConnect } = h.props
		const action = needsReauth ? 'Reconnect' : 'Connect'
		return h.div.class('rounded-lg border border-dashed border-muted-foreground/25 px-4 py-3').children(
			h.div.class('flex items-start gap-3').children(
				h.div
					.class('rounded-md bg-muted p-2 mt-0.5')
					.children(
						needsReauth
							? Icon(h, 'RefreshCw', RefreshCw, { class: 'size-4 text-muted-foreground' })
							: Icon(h, 'Link2', Link2, { class: 'size-4 text-muted-foreground' }),
					),
				h.div.class('flex-1 space-y-1.5').children(
					h.p.class('text-sm font-medium').children(`${action} ${name}`),
					h.p
						.class('text-xs text-muted-foreground')
						.children(
							isAdmin
								? `${action} your ${name} integration to import tickets directly.`
								: `Ask your admin to ${action.toLowerCase()} ${name} to enable ticket import.`,
						),
					isAdmin &&
						h.div.class('flex flex-wrap items-center gap-2 pt-0.5').children(
							onConnect !== undefined &&
								Button(h, { type: 'button', size: 'sm' })
									.disabled(model.isPending)
									.on('click', IntegrationCTAMessage.ClickedConnect())
									.children(model.isPending ? `${action}ing...` : `${action} ${name}`),
							h.a
								.attrs({ href: settingsUrl })
								.class(
									'inline-flex items-center gap-1 text-xs text-accent hover:text-accent/80 transition-colors',
								)
								.on('click', IntegrationCTAMessage.ClickedOpenSettings(), { preventDefault: true })
								.children('Open settings', Icon(h, 'ExternalLink', ExternalLink, { class: 'size-3' })),
						),
					model.error !== null &&
						h.p.attrs({ role: 'alert' }).class('text-xs text-destructive').children(model.error),
				),
			),
		)
	},
})
