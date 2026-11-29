import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { DropdownMenuItem } from '@humanlayer/ui/components/dropdown-menu.ui'
import { Schema } from 'effect'

import { ArtifactActionTray } from '../ArtifactActionTray.ui'
import { ArtifactsListPure } from '../ArtifactsListPure.ui'
import {
	FIXTURE_EMPTY_ARTIFACTS,
	FIXTURE_MIXED_ARTIFACTS,
	FIXTURE_SINGLE_CATEGORY_ARTIFACTS,
} from '../storybook/artifact-list-fixtures'

const ArtifactsListDemoMessage = UiSchema.TaggedEnum({
	ClickedArtifact: { artifactId: Schema.String },
	ToggledGrouped: { grouped: Schema.Boolean },
})

export const ArtifactsListDemoScenario = Schema.Literals([
	'mixed',
	'grouped',
	'flat',
	'empty',
	'footer',
	'menu',
	'focus',
])

export const COMMENT_COUNTS = { a1: 2, a3: 1 }

export const ArtifactsListDemo = Html.component({
	name: 'ArtifactsListDemo',
	props: Schema.Struct({ scenario: ArtifactsListDemoScenario }),
	model: Schema.Struct({ grouped: Schema.Boolean }),
	message: ArtifactsListDemoMessage,
}).make({
	init: ($) => ({ grouped: $.props.scenario === 'grouped' }),
	update: {
		ClickedArtifact: ($) => $.model,
		ToggledGrouped: ($, { grouped }) => $.evolve({ grouped }),
	},
	view: (h, model) => {
		const { scenario } = h.props
		return ArtifactsListPure(h, {
			artifacts:
				scenario === 'empty'
					? FIXTURE_EMPTY_ARTIFACTS
					: scenario === 'flat'
						? FIXTURE_SINGLE_CATEGORY_ARTIFACTS
						: FIXTURE_MIXED_ARTIFACTS,
			commentCounts: COMMENT_COUNTS,
			onArtifactClick: (artifactId) => ArtifactsListDemoMessage.ClickedArtifact({ artifactId }),
			segmentByReadWriteEdit: scenario !== 'flat',
			groupByFrontmatterType: model.grouped,
			onGroupByFrontmatterTypeChange:
				scenario === 'grouped' ? (grouped) => ArtifactsListDemoMessage.ToggledGrouped({ grouped }) : undefined,
			footerActions:
				scenario === 'footer'
					? Button(h, { variant: 'ghost', size: 'sm' }).class('text-xs').children('Add artifact')
					: undefined,
			attachMenu:
				scenario === 'menu'
					? (_artifact, button) =>
							h.div.class('border border-dashed border-[var(--terminal-accent)]').children(button)
					: undefined,
			focusCursor: scenario === 'focus' ? 'artifact-list' : undefined,
		})
	},
})

const ArtifactActionTrayDemoMessage = UiSchema.TaggedEnum({ PickedOverflowAction: { value: Schema.String } })

const ghost = <Msg>(h: Html.H<Msg>, label: string) => Button(h, { variant: 'ghost', size: 'sm' }).children(label)

export const ArtifactActionTrayDemo = Html.component({
	name: 'ArtifactActionTrayDemo',
	props: Schema.Struct({ withOptionalLeading: Schema.Boolean }),
	model: Schema.Struct({}),
	message: ArtifactActionTrayDemoMessage,
}).make({
	init: () => ({}),
	update: { PickedOverflowAction: ($) => $.model },
	view: (h) =>
		ArtifactActionTray(h, {
			actions: [
				{
					key: 'view-mode',
					placement: 'leading',
					items: [{ value: 'view-mode', label: 'View mode' }],
					inline: ghost(h, 'View mode'),
					overflow: (menu) => [DropdownMenuItem(h, menu, { value: 'view-mode', children: ['View mode'] })],
				},
				{
					key: 'search',
					placement: 'trailing',
					items: [{ value: 'search', label: 'Search in artifact' }],
					inline: ghost(h, 'Search'),
					overflow: (menu) => [
						DropdownMenuItem(h, menu, { value: 'search', children: ['Search in artifact'] }),
					],
				},
				{
					key: 'copy',
					placement: 'trailing',
					items: [{ value: 'copy', label: 'Copy content' }],
					inline: ghost(h, 'Copy'),
					overflow: (menu) => [DropdownMenuItem(h, menu, { value: 'copy', children: ['Copy content'] })],
				},
				{
					key: 'comments',
					placement: 'trailing',
					items: [{ value: 'comments', label: 'Comments' }],
					inline: ghost(h, 'Comments'),
					overflow: (menu) => [DropdownMenuItem(h, menu, { value: 'comments', children: ['Comments'] })],
				},
			],
			overflowOrder: ['view-mode', 'artifact-actions', 'viewer-version', 'copy', 'comments', 'search'],
			optionalLeading: h.props.withOptionalLeading
				? h.span.class('truncate text-xs').children('artifact-name.md')
				: undefined,
			fixedAction: Button(h, { variant: 'ghost', size: 'icon' })
				.class('h-8 w-8')
				.attr('aria-label', 'Exit')
				.children('×'),
			size: 'default',
			onOverflowPicked: (value) => ArtifactActionTrayDemoMessage.PickedOverflowAction({ value }),
		}),
})
