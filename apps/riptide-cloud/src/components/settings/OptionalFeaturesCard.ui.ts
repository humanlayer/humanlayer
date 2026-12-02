import type { Html } from '@effect/ui/html'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@humanlayer/ui/components/card.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'

// `OptionalFeaturesCard(h, { experimentalSubagentsEnabled, onExperimentalSubagentsChange, isLoading, isPending })`.
export const OptionalFeaturesCard = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly experimentalSubagentsEnabled: boolean
		readonly onExperimentalSubagentsChange: (checked: boolean) => NoInfer<Msg> | undefined
		readonly isLoading: boolean
		readonly isPending: boolean
	},
) =>
	Card(h, { class: 'p-4' }).children(
		CardHeader(h).children(
			CardTitle(h).children('Optional Features'),
			CardDescription(h).children(
				'Enable or disable optional features for your organization. When disabled, users cannot enable these features in their settings.',
			),
		),
		CardContent(h, { class: 'space-y-4' }).children(
			h.div.class('flex items-center justify-between gap-4').children(
				h.div
					.class('space-y-1')
					.children(
						Label(h, { class: 'text-sm font-medium' }).children('Experimental Subagents'),
						h.p
							.class('text-sm text-muted-foreground')
							.children('Allow users to enable experimental subagent features in their sessions.'),
					),
				Switch(h, {
					checked: input.experimentalSubagentsEnabled,
					onCheckedChange: input.onExperimentalSubagentsChange,
					disabled: input.isLoading || input.isPending,
				}),
			),
		),
	)
