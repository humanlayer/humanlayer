import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { ArtifactViewMode } from '@humanlayer/ui/components/artifact-viewer.ui'
import { ArtifactViewer, ArtifactViewerTabs } from '@humanlayer/ui/components/artifact-viewer.ui'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@humanlayer/ui/components/sheet.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { ChevronLeft, FileText } from 'lucide'

export interface MobileArtifactItem {
	artifactId: string
	filename: string
	/** Category label e.g. 'source', 'new', 'edited', 'unreferenced' */
	category: string
	/** Has comment threads with agent/teammate activity the user hasn't viewed. */
	hasUnreadComments?: boolean
}

function getCategoryColor(category: string): string {
	switch (category) {
		case 'new':
			return 'text-[var(--terminal-success)]'
		case 'edited':
			return 'text-[var(--terminal-warning)]'
		case 'source':
			return 'text-[var(--terminal-accent)]'
		default:
			return 'text-muted-foreground'
	}
}

export interface MobileArtifactSheetInput<Msg> {
	/** Names the sheet and its viewer; give each sheet drawn in one view its own. */
	readonly key?: string | undefined
	readonly isOpen: boolean
	/** Told when the sheet asks to open or close (the overlay, Escape, the close button). */
	readonly onOpenChange: (open: boolean) => Msg
	readonly artifacts: ReadonlyArray<MobileArtifactItem>
	readonly selectedArtifactId: string | null
	readonly selectedArtifactContent?: string | undefined
	readonly onArtifactSelect: (artifactId: string) => Msg
	readonly onArtifactClose: Msg
	/** Replaces the shared viewer for the selected artifact. */
	readonly artifactViewerSlot?: View.Input<Msg> | undefined
	/** Optional control rendered in the viewer header, right of the filename. */
	readonly headerAccessory?: View.Input<Msg> | undefined
	readonly viewMode: ArtifactViewMode
	readonly onViewModeChange: (mode: ArtifactViewMode) => Msg
}

/**
 * Slide-in Sheet (from the right) that shows:
 *   - Artifact list view when no artifact is selected
 *   - Artifact content viewer when an artifact is selected
 * `MobileArtifactSheet(h, { key?, isOpen, onOpenChange: (open) => msg, artifacts, selectedArtifactId, ... })`. The sheet is
 * drawn in the top layer, so call it anywhere in the view. `onSendToSession` of the React props is not read by the
 * component and is not ported.
 */
export const MobileArtifactSheet = <Msg>(h: Html.H<Msg>, input: MobileArtifactSheetInput<Msg>) => {
	const { artifacts, selectedArtifactContent } = input
	const key = input.key ?? 'mobile-artifact-sheet'
	const selectedArtifact = input.selectedArtifactId
		? artifacts.find((a) => a.artifactId === input.selectedArtifactId)
		: null

	const viewer = (item: MobileArtifactItem) =>
		h.div.class('flex flex-col h-full overflow-hidden').children(
			h.div.class('flex items-center gap-2 p-3 border-b border-border shrink-0').children(
				h.button
					.attrs({ type: 'button', 'aria-label': 'Back to artifact list' })
					.class(
						'flex h-11 w-11 -ml-2 shrink-0 items-center justify-center rounded hover:bg-accent/10 transition-colors',
					)
					.on('click', input.onArtifactClose)
					.children(Icon(h, 'ChevronLeft', ChevronLeft, { class: 'h-4 w-4 text-muted-foreground' })),
				h.span.class('flex-1 min-w-0 text-sm font-medium truncate font-mono').children(item.filename),
				ArtifactViewerTabs(h, {
					key: `${key}-tabs`,
					value: input.viewMode,
					onValueChange: input.onViewModeChange,
					fileName: item.filename,
				}),
				input.headerAccessory,
			),
			h.div.class('flex-1 min-w-0 overflow-y-auto overscroll-contain').children(
				selectedArtifactContent === undefined
					? h.div
							.class('flex items-center justify-center h-full text-sm text-muted-foreground')
							.children('Loading…')
					: (input.artifactViewerSlot ??
							ArtifactViewer(h, {
								key: `${key}-viewer`,
								content: selectedArtifactContent,
								fileName: item.filename,
								noBorder: true,
								hideHeader: true,
								showHotkeyHints: false,
								hideCommentGutter: true,
								tabValue: input.viewMode,
								onTabValueChange: input.onViewModeChange,
							})),
			),
		)

	const list = () =>
		h.div.class('flex flex-col h-full overflow-hidden').children(
			h.div
				.class('px-4 py-3 border-b border-border shrink-0')
				.children(
					h.p.class('text-sm font-medium').children('Artifacts'),
					h.p
						.class('text-xs text-muted-foreground mt-0.5')
						.children(`${artifacts.length} file${artifacts.length !== 1 ? 's' : ''}`),
				),
			h.div.class('flex-1 overflow-y-auto overscroll-contain').children(
				artifacts.length === 0
					? h.div
							.class('flex flex-col items-center justify-center h-full gap-2 text-muted-foreground')
							.children(
								Icon(h, 'FileText', FileText, { class: 'h-8 w-8 opacity-40' }),
								h.p.class('text-sm').children('No artifacts yet'),
							)
					: h.div.class('divide-y divide-border').children(
							artifacts.map((artifact) =>
								h.button
									.key(artifact.artifactId)
									.attrs({ type: 'button' })
									.class(
										cn(
											'w-full flex items-center gap-3 px-4 py-3 min-h-[48px]',
											'text-left hover:bg-accent/5 active:bg-accent/10 transition-colors',
										),
									)
									.on('click', input.onArtifactSelect(artifact.artifactId))
									.children(
										Icon(h, 'FileText', FileText, {
											class: cn('h-4 w-4 shrink-0', getCategoryColor(artifact.category)),
										}),
										h.div
											.class('flex-1 min-w-0')
											.children(
												h.p.class('text-sm font-mono truncate').children(artifact.filename),
												h.p
													.class(
														cn('text-xs capitalize', getCategoryColor(artifact.category)),
													)
													.children(artifact.category),
											),
										artifact.hasUnreadComments
											? h.span
													.class('size-1.5 shrink-0 bg-[var(--terminal-accent)]')
													.attrs({ 'aria-label': 'New comment activity' })
											: null,
									),
							),
						),
			),
		)

	return Sheet(h, {
		key,
		props: { open: input.isOpen },
		onEmit: {
			RequestedOpen: () => input.onOpenChange(true),
			RequestedClose: () => input.onOpenChange(false),
		},
		view: (sheet) =>
			SheetContent(h, sheet, {
				side: 'right',
				class: cn(
					'p-0 flex flex-col',
					// Viewer mode hides the Sheet's built-in close X: the back caret handles navigation there, and the X collided
					// with the comments accessory in the same corner. List mode keeps it as the dismiss.
					selectedArtifact
						? 'w-screen max-w-none sm:max-w-none rounded-none [&>button]:hidden'
						: 'w-[85vw] max-w-[360px]',
				),
				style: selectedArtifact ? { height: 'calc(100dvh - var(--keyboard-inset, 0px))' } : undefined,
				children: [
					SheetHeader(h, { class: 'sr-only' }).children(SheetTitle(h, sheet).children('Artifacts')),
					selectedArtifact ? viewer(selectedArtifact) : list(),
				],
			}) ?? h.text(''),
	})
}
