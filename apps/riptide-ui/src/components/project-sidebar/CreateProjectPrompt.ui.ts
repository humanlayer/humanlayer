import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { HoverCard, HoverCardButtonTrigger, HoverCardContent } from '@humanlayer/ui/components/hover-card.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Schema } from 'effect'
import { CircleHelp } from 'lucide'

import { ProjectExplanation } from '@/components/projects/ProjectExplanation.ui'

const HELP_ID = 'sidebar-project-help'

export const CreateProjectPromptEvents = UiSchema.TaggedEnum({
	RequestedCreate: {},
})

const CreateProjectPromptMessage = UiSchema.TaggedEnum({
	ClickedCreate: {},
	ClickedHelp: {},
	ChangedOpenHelpCard: { open: Schema.Boolean },
})

export const CreateProjectPrompt = Html.component({
	name: 'CreateProjectPrompt',
	props: Schema.Struct({}),
	model: Schema.Struct({ helpOpen: Schema.Boolean }),
	message: CreateProjectPromptMessage,
	events: CreateProjectPromptEvents,
}).make({
	init: () => ({ helpOpen: false }),
	update: {
		ClickedCreate: ($) => $.emit(CreateProjectPromptEvents.RequestedCreate()),
		ClickedHelp: ($) => $.evolve({ helpOpen: true }),
		ChangedOpenHelpCard: ($, { open }) => $.evolve({ helpOpen: open }),
	},
	view: (h, model) =>
		HoverCard(h, {
			props: { open: model.helpOpen, side: 'right', align: 'start', sideOffset: 4 },
			onEmit: { ChangedOpen: ({ open }) => CreateProjectPromptMessage.ChangedOpenHelpCard({ open }) },
			view: (hoverCard) =>
				h.div.class('flex items-center gap-1 px-3 py-2').children(
					Button(h, { variant: 'outline', size: 'sm' })
						.on('click', CreateProjectPromptMessage.ClickedCreate())
						.children('Create a project'),
					HoverCardContent(h, hoverCard, {
						id: HELP_ID,
						class: 'w-80 space-y-3 text-xs',
						children: ProjectExplanation(h),
					}),
					HoverCardButtonTrigger(
						hoverCard,
						Button(h, { variant: 'ghost', size: 'icon', class: 'size-7 text-muted-foreground' })
							.attrs({
								'aria-label': 'About projects',
								'aria-expanded': String(model.helpOpen),
								'aria-controls': model.helpOpen ? HELP_ID : undefined,
							})
							.on('click', CreateProjectPromptMessage.ClickedHelp()),
					).children(Icon(h, 'CircleQuestionMark', CircleHelp, { class: 'size-4' })),
				),
		}),
})
