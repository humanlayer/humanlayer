import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@humanlayer/ui/components/card.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Separator } from '@humanlayer/ui/components/separator.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Schema } from 'effect'
import { CircleAlert, CircleCheckBig, Link2 } from 'lucide'

const LinearStatusBadgeMessage = UiSchema.TaggedEnum({
	EnteredBadge: {},
	LeftBadge: {},
	ClickedDisconnect: {},
})

const LinearStatusBadgeEvents = UiSchema.TaggedEnum({
	Disconnected: {},
})

// The connected badge that turns into a "Disconnect?" button while hovered.
const LinearStatusBadge = Html.component({
	name: 'LinearStatusBadge',
	props: Schema.Struct({ isPending: Schema.Boolean }),
	model: Schema.Struct({ hovered: Schema.Boolean }),
	message: LinearStatusBadgeMessage,
	events: LinearStatusBadgeEvents,
}).make({
	init: () => ({ hovered: false }),
	update: {
		EnteredBadge: ($) => $.evolve({ hovered: true }),
		LeftBadge: ($) => $.evolve({ hovered: false }),
		ClickedDisconnect: ($) => $.emit(LinearStatusBadgeEvents.Disconnected()),
	},
	view: (h, model) =>
		h.props.isPending
			? Badge(h, { variant: 'secondary', class: 'gap-1' }).children('Disconnecting...')
			: h.div
					.on('mouseenter', LinearStatusBadgeMessage.EnteredBadge())
					.on('mouseleave', LinearStatusBadgeMessage.LeftBadge())
					.children(
						model.hovered
							? Badge(h, { variant: 'destructive', class: 'gap-1 cursor-pointer' })
									.on('click', LinearStatusBadgeMessage.ClickedDisconnect())
									.children('Disconnect?')
							: Badge(h, { variant: 'default', class: 'gap-1' }).children(
									Icon(h, 'CircleCheckBig', CircleCheckBig, { class: 'h-3 w-3' }),
									'Connected',
								),
					),
})

// `LinearIntegrationCard(h, { connected, ..., onToggleIntegration: (checked) => msg, onDisconnect: () => msg, ... })`.
export const LinearIntegrationCard = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly connected: boolean
		readonly needsReauth?: boolean | undefined
		readonly linearIntegrationEnabled: boolean
		readonly onToggleIntegration: (checked: boolean) => NoInfer<Msg> | undefined
		readonly onDisconnect: () => NoInfer<Msg> | undefined
		readonly onConnect: () => NoInfer<Msg> | undefined
		readonly onReconnect: () => NoInfer<Msg> | undefined
		readonly isSettingsLoading: boolean
		readonly isSettingsPending: boolean
		readonly isDisconnectPending: boolean
	},
) =>
	Card(h, { class: 'p-4' }).children(
		CardHeader(h).children(
			CardTitle(h).children('Linear Integration'),
			CardDescription(h).children('Connect your Linear workspace to sync issue status and link artifacts.'),
		),
		CardContent(h, { class: 'space-y-4' }).children(
			input.connected
				? h.div.class('space-y-3').children(
						h.div.class('flex items-center justify-between gap-4').children(
							h.div
								.class('space-y-1')
								.children(
									Label(h, { class: 'text-sm font-medium' }).children('Enable Linear Integration'),
									h.p
										.class('text-sm text-muted-foreground')
										.children('Allow users to create tasks from Linear issues.'),
								),
							Switch(h, {
								checked: input.linearIntegrationEnabled,
								onCheckedChange: input.onToggleIntegration,
								disabled: input.isSettingsLoading || input.isSettingsPending,
							}),
						),
						Separator(h),
						h.div.class('flex items-center justify-between').children(
							h.div
								.class('flex items-center gap-2')
								.children(
									Icon(h, 'Link2', Link2, { class: 'h-4 w-4 text-muted-foreground' }),
									h.span.class('text-sm').children('Linear workspace connected'),
								),
							input.needsReauth
								? Button(h, { size: 'sm', variant: 'destructive' })
										.on('click', input.onReconnect)
										.children(
											Icon(h, 'CircleAlert', CircleAlert, { class: 'mr-1 h-3 w-3' }),
											'Reconnect',
										)
								: LinearStatusBadge(h, {
										props: { isPending: input.isDisconnectPending },
										onEmit: { Disconnected: () => input.onDisconnect() },
									}),
						),
					)
				: Button(h, { variant: 'outline', class: 'w-full' })
						.on('click', input.onConnect)
						.children(Icon(h, 'Link2', Link2, { class: 'mr-2 h-4 w-4' }), 'Connect Linear'),
		),
	)
