import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { createElement } from 'react'
import { toast } from 'sonner'

import { CodeLayerToastButtons } from '@/components/CodeLayerToastButtons.react'
import { DismissableToastTitle } from '@/components/DismissableToastTitle.react'

const updateToastId = (version: string) => `update-available-${version}`

// The global toaster outlives the handler that shows it, and sonner draws React nodes.
const showUpdateAvailableToast = ({ version, onViewUpdate }: { version: string; onViewUpdate: () => void }) => {
	const toastId = updateToastId(version)

	toast(
		createElement(DismissableToastTitle, {
			title: 'Update Available',
			titleClassName: 'font-bold text-[var(--terminal-info)]',
			description: `Version ${version}`,
			onDismiss: () => toast.dismiss(toastId),
		}),
		{
			id: toastId,
			duration: 8000,
			action: createElement(CodeLayerToastButtons, {
				action: {
					label: 'View Update',
					onClick: () => {
						toast.dismiss(toastId)
						onViewUpdate()
					},
				},
				variant: 'info',
				toastId,
			}),
		},
	)
}

const dismissUpdateAvailableToast = (version: string) => {
	toast.dismiss(updateToastId(version))
}

const UpdateCheckHandlerMessage = UiSchema.TaggedEnum({
	ReceivedCriticalUpdate: {},
	ClickedViewUpdateToast: {},
})

// The notification's action opens the modal that `UpdateProvider` owns, so the handler asks its caller to.
export const UpdateCheckHandlerEvents = UiSchema.TaggedEnum({ RequestedOpenUpdateModal: {} })

// One notification per update version, for as long as the Subscription is declared: it opens the modal at once for a critical update (urgency as the version first showed it) and dismisses its toast when it stops.
const updateNotificationStream = (version: string, critical: boolean) =>
	Stream.callback<typeof UpdateCheckHandlerMessage.Type>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				if (critical) {
					Queue.offerUnsafe(queue, UpdateCheckHandlerMessage.ReceivedCriticalUpdate())
				}
				showUpdateAvailableToast({
					version,
					onViewUpdate: () => {
						Queue.offerUnsafe(queue, UpdateCheckHandlerMessage.ClickedViewUpdateToast())
					},
				})
			}),
			() => Effect.sync(() => dismissUpdateAvailableToast(version)),
		),
	)

// Shows the "Update Available" toast for the update in `version` (`null` for none). Draws nothing.
// Draw it as `UpdateCheckHandler(h, { props: { version: update?.version ?? null, urgency }, onEmit: { RequestedOpenUpdateModal: () => msg } })`.
export const UpdateCheckHandler = Html.component({
	name: 'UpdateCheckHandler',
	props: Schema.Struct({
		version: Schema.NullOr(Schema.String),
		urgency: Schema.Literals(['normal', 'critical']),
	}),
	model: Schema.Struct({}),
	message: UpdateCheckHandlerMessage,
	events: UpdateCheckHandlerEvents,
}).make({
	init: () => ({}),
	update: {
		ReceivedCriticalUpdate: ($) => $.emit(UpdateCheckHandlerEvents.RequestedOpenUpdateModal()),
		ClickedViewUpdateToast: ($) => $.emit(UpdateCheckHandlerEvents.RequestedOpenUpdateModal()),
	},
	subscriptions: ({ props }) => {
		const { version, urgency } = props
		return [
			version !== null &&
				Subscription.make('update-notification', [version], ([shownVersion]) =>
					updateNotificationStream(shownVersion, urgency === 'critical'),
				),
		]
	},
	view: (h) => h.text(''),
})
