import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Popover, PopoverContent, PopoverTrigger } from '@humanlayer/ui/components/popover.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema, Stream } from 'effect'
import { ChevronDown } from 'lucide'

import { appHotkeyStream, hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { FOCUSED_AREAS } from '@/hooks/stores/focus-areas'
import { getArtifactIconNode } from '@/utils/artifact-icon.ui'
import type { SessionArtifact } from '@/utils/sidebar-transforms'

import { ArtifactsListPure } from './ArtifactsListPure.ui'

const ArtifactSwitcherPopoverMessage = UiSchema.TaggedEnum({
	ChangedPopoverOpen: { open: Schema.Boolean },
	PressedToggleHotkey: {},
	PressedEscape: {},
	ClickedArtifact: { id: Schema.String },
})

export const ArtifactSwitcherPopoverProps = Schema.Struct({
	artifacts: opaque<ReadonlyArray<SessionArtifact>>(),
	selectedArtifactId: Schema.NullOr(Schema.String),
	// Map of artifact id to the count of open unresolved comments, shown next to each row.
	commentCounts: Schema.Record(Schema.String, Schema.Number),
	// Host-surface hotkey scopes where shift+a opens this instance. Every host names its own scopes.
	toggleHotkeyScopes: Schema.Array(Schema.String),
})

// `onArtifactSelect(id)`.
export const ArtifactSwitcherPopoverEvents = UiSchema.TaggedEnum({
	RequestedSelectArtifact: { id: Schema.String },
})

const TRIGGER_CLASS =
	'flex h-7 max-w-[280px] cursor-pointer items-center gap-1.5 rounded-none border border-[var(--terminal-accent)]/40 bg-transparent px-2 text-xs text-[var(--terminal-fg)] transition-colors hover:border-[var(--terminal-accent)]/70 hover:bg-[var(--terminal-accent)]/10 active:opacity-80'

const scopesOf = (key: string): string[] => (key === '' ? [] : key.split(','))

// The artifact switcher: a trigger button over a popover with the artifact list. The popover and its trigger share a
// `contents` wrapper, as a top-layer popup can't sit inside the trigger button.
// Draw it as `ArtifactSwitcherPopover(h, { props: { artifacts, selectedArtifactId, commentCounts, toggleHotkeyScopes }, onEmit: { RequestedSelectArtifact: ({ id }) => msg } })`.
export const ArtifactSwitcherPopover = Html.component({
	name: 'ArtifactSwitcherPopover',
	props: ArtifactSwitcherPopoverProps,
	model: Schema.Struct({ open: Schema.Boolean, triggerId: Schema.String }),
	message: ArtifactSwitcherPopoverMessage,
	events: ArtifactSwitcherPopoverEvents,
}).make({
	// The kit places the popup against a trigger by id: without an explicit one it can land at the top-left corner.
	init: () => ({ open: false, triggerId: `artifact-switcher-${crypto.randomUUID()}` }),
	update: {
		ChangedPopoverOpen: ($, { open }) => $.evolve({ open }),
		PressedToggleHotkey: ($) => $.evolve({ open: (open) => !open }),
		PressedEscape: ($) => $.evolve({ open: false }),
		ClickedArtifact: ($, { id }) =>
			$.evolve({ open: false }).emit(ArtifactSwitcherPopoverEvents.RequestedSelectArtifact({ id })),
	},
	subscriptions: ({ model, props }) => [
		// While open, this instance owns the shared ARTIFACT_SWITCHER scope, and only then does it listen there. Multiple
		// switchers can be mounted at once (sidebar viewer + fullscreen overlay); registering a closed instance in the
		// shared scope would make another instance's open popover drive it too.
		model.open &&
			Subscription.make(
				'artifact-switcher-scope',
				hotkeyScopeStream({ scope: HOTKEY_SCOPES.ARTIFACT_SWITCHER, componentName: 'ArtifactSwitcherPopover' }),
			),
		Subscription.make('toggle-hotkey', [model.open, props.toggleHotkeyScopes.join(',')], ([open, scopesKey]) =>
			appHotkeyStream('shift+a', {
				scopes: open ? [HOTKEY_SCOPES.ARTIFACT_SWITCHER] : scopesOf(scopesKey),
				area: FOCUSED_AREAS.RIGHT_PANE,
				preventDefault: true,
			}).pipe(Stream.map(() => ArtifactSwitcherPopoverMessage.PressedToggleHotkey())),
		),
		model.open &&
			Subscription.make(
				'escape',
				hotkeyStream('Escape', { scopes: [HOTKEY_SCOPES.ARTIFACT_SWITCHER], preventDefault: true }).pipe(
					Stream.map(() => ArtifactSwitcherPopoverMessage.PressedEscape()),
				),
			),
	],
	view: (h, model) => {
		const { artifacts, selectedArtifactId, commentCounts } = h.props
		const selected = artifacts.find((a) => a.id === selectedArtifactId)
		const selectedName = selected?.path.split('/').pop() ?? 'Artifacts'
		const triggerIcon = getArtifactIconNode(
			h,
			{
				fileName: selected?.path.split('/').pop() ?? '',
				category: selected?.categories?.[0],
				storageType: selected?.storageType,
			},
			'h-3 w-3',
		)

		return Popover(h, {
			props: { open: model.open, align: 'start', sideOffset: 8, triggerId: model.triggerId },
			onEmit: { ChangedOpen: ({ open }) => ArtifactSwitcherPopoverMessage.ChangedPopoverOpen({ open }) },
			view: (popover) =>
				h.div.class('contents').children(
					PopoverContent(h, popover, {
						class: 'p-2 w-80 max-h-96 overflow-y-auto',
						children: [
							ArtifactsListPure(h, {
								artifacts,
								onArtifactClick: (id) => ArtifactSwitcherPopoverMessage.ClickedArtifact({ id }),
								commentCounts,
							}),
						],
					}),
					PopoverTrigger(
						popover,
						h.button.attr('type', 'button').attr('id', model.triggerId).class(TRIGGER_CLASS),
					).children(
						triggerIcon,
						h.span.class('truncate max-w-[180px]').children(selectedName),
						KeyboardShortcut(h, { size: 'xs' }).children('⇧+A'),
						Icon(h, 'ChevronDown', ChevronDown, { class: 'h-3 w-3' }),
					),
				),
		})
	},
})
