import type { Html } from '@effect/ui/html'
import type { ArtifactViewMode } from '@humanlayer/ui/components/artifact-viewer.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { clampArtifactViewMode } from '@humanlayer/ui/lib/file-types'
import { Menu } from 'lucide'

import type { MobileArtifactItem } from '@/mobile/components/pure/MobileArtifactSheet.ui'

import { WiredMobileArtifactSheet } from './WiredMobileArtifactSheet.ui'

// What the controller held: whether the drawer is open, the artifact it shows, and the view mode. The page that draws
// the controller keeps this in its Model, and one Subscription for the artifact's content (React's `useArtifactContent`):
//   Subscription.make('artifact-content', [state.selectedArtifactId], ([id]) =>
//     artifactContentStream(id).pipe(Stream.map(ChangedArtifactContent)))      // `@/hooks/live-queries/useArtifactContent.ui`
// and passes `selectedArtifactContent: read.artifact?.content ?? undefined` to the controller.
export interface ArtifactsControllerState {
	readonly isOpen: boolean
	readonly selectedArtifactId: string | null
	readonly viewMode: 'rendered' | 'raw'
}

export const initialArtifactsControllerState: ArtifactsControllerState = {
	isOpen: false,
	selectedArtifactId: null,
	viewMode: 'rendered',
}

// The controller's handlers as transitions: `setIsOpen(true)` (the trigger, the sheet's `RequestedOpen`).
export const openedArtifactsController = (state: ArtifactsControllerState): ArtifactsControllerState => ({
	...state,
	isOpen: true,
})

// `handleOpenChange(false)`: closing the drawer also drops the selected artifact.
export const closedArtifactsController = (state: ArtifactsControllerState): ArtifactsControllerState => ({
	...state,
	isOpen: false,
	selectedArtifactId: null,
})

// `handleArtifactSelect`.
export const pickedArtifact = (state: ArtifactsControllerState, artifactId: string): ArtifactsControllerState => ({
	...state,
	selectedArtifactId: artifactId,
	isOpen: true,
})

// `onArtifactClose`.
export const closedArtifact = (state: ArtifactsControllerState): ArtifactsControllerState => ({
	...state,
	selectedArtifactId: null,
})

// `onViewModeChange`: the drawer never keeps the diff mode.
export const pickedViewMode = (state: ArtifactsControllerState, mode: ArtifactViewMode): ArtifactsControllerState =>
	mode === 'diff' ? state : { ...state, viewMode: mode }

export interface ArtifactsControllerMessages<Msg> {
	readonly ClickedOpenArtifacts: NoInfer<Msg>
	readonly RequestedOpenArtifactSheet: NoInfer<Msg>
	readonly RequestedCloseArtifactSheet: NoInfer<Msg>
	readonly PickedArtifact: (artifactId: string) => NoInfer<Msg>
	readonly RequestedCloseArtifact: NoInfer<Msg>
	readonly PickedViewMode: (mode: ArtifactViewMode) => NoInfer<Msg>
}

/**
 * The artifacts drawer of the mobile pages: a menu button (only when there are artifacts) and the sheet it opens. React
 * passed both to a render prop; here they come back as `{ trigger, sheet }` for the caller to place.
 *   const { trigger, sheet } = WiredMobileArtifactsController(h, { artifacts, unreadCount, state, selectedArtifactContent,
 *     onSendToSession, messages })
 * `onSendToSession` is the session page's `sendMessageToSession`; leave it out on the task page.
 */
export const WiredMobileArtifactsController = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly artifacts: ReadonlyArray<MobileArtifactItem>
		readonly unreadCount?: number | undefined
		readonly state: ArtifactsControllerState
		readonly selectedArtifactContent: string | undefined
		readonly onSendToSession?: ((text: string) => 'queued' | 'sent' | false) | undefined
		readonly messages: ArtifactsControllerMessages<Msg>
	},
) => {
	const { artifacts, unreadCount = 0, state, messages } = input
	const selectedFilename =
		artifacts.find((artifact) => artifact.artifactId === state.selectedArtifactId)?.filename ?? ''
	const viewMode = clampArtifactViewMode(selectedFilename, state.viewMode)

	const trigger =
		artifacts.length > 0
			? Button(h, { variant: 'ghost', size: 'icon', class: 'relative size-11' })
					.attrs({
						'aria-label':
							unreadCount > 0
								? `Open artifacts (${unreadCount} comment threads with new activity)`
								: 'Open artifacts',
					})
					.on('click', messages.ClickedOpenArtifacts)
					.children(
						Icon(h, 'Menu', Menu, { class: 'h-5 w-5' }),
						unreadCount > 0
							? h.span
									.class('absolute top-2 right-2 size-1.5 bg-[var(--terminal-accent)]')
									.attrs({ 'aria-hidden': 'true' })
							: null,
					)
			: undefined

	const sheet = WiredMobileArtifactSheet(h, {
		props: {
			isOpen: state.isOpen,
			artifacts,
			selectedArtifactId: state.selectedArtifactId,
			selectedArtifactContent: input.selectedArtifactContent,
			viewMode,
			onSendToSession: input.onSendToSession,
		},
		onEmit: {
			RequestedOpen: () => messages.RequestedOpenArtifactSheet,
			RequestedClose: () => messages.RequestedCloseArtifactSheet,
			PickedArtifact: ({ artifactId }) => messages.PickedArtifact(artifactId),
			RequestedCloseArtifact: () => messages.RequestedCloseArtifact,
			RequestedViewMode: ({ mode }) => messages.PickedViewMode(mode),
		},
	})

	return { trigger, sheet }
}
