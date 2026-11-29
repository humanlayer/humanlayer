import { UiSchema } from '@effect/ui'
import { Effect, Predicate, Schema } from 'effect'
import { toast } from 'sonner'

import type { ArtifactSharingDialogSource } from '@/hooks/stores/artifactSharingDialogStore'
import {
	artifactLocalFilePath,
	copyArtifactPath,
	copyArtifactRelativePath,
	copyToClipboard,
	hasArtifactCloudActions,
	hasArtifactFileActions,
	openArtifactInEditor,
} from '@/hooks/useArtifactActions.ui'
import { openSharingDialog } from '@/hooks/useArtifactSharingDialog.ui'

// `ArtifactActionsMenuItems` took the menu's item and separator components. The kit's menus list their items up front,
// so the port is the list itself and the Effect each entry runs:
//   const entries = artifactActionsMenuEntries({ artifactId, filePath, workingDirectory, content, showDelete })
//   // `items` of the DropdownMenu / ContextMenu owner: entries.flatMap((entry) => (Predicate.isTagged(entry, 'Item') ? [{ value: entry.value, label: entry.label }] : []))
//   // In the menu's content: `...ArtifactActionsMenuItems(entries, { item: (entry, key) => MenuItem(...).key(key), separator: (key) => MenuSeparator(...).key(key) })`
//   // On `Picked({ value })`: `value === 'delete'` is the caller's own `onDelete`; every other value is `runArtifactAction(value, input)`.
// `workingDirectory` is the Model's copy of `localTaskArtifactDirectoryStream(taskId)` (from `useLocalTaskArtifactDirectory.ui`).

export const ArtifactActionValue = Schema.Literals([
	'copy-contents',
	'share',
	'open-in-editor',
	'copy-path',
	'copy-relative-path',
	'delete',
])
export type ArtifactActionValue = typeof ArtifactActionValue.Type

export const ArtifactActionsMenuEntry = UiSchema.TaggedEnum({
	Item: {
		value: ArtifactActionValue,
		label: Schema.String,
		/** Drawn with the destructive item (`MenuItemDestructive`). */
		destructive: Schema.Boolean,
	},
	Separator: {},
})
export type ArtifactActionsMenuEntry = typeof ArtifactActionsMenuEntry.Type
export type ArtifactActionItemEntry = Extract<ArtifactActionsMenuEntry, { readonly _tag: 'Item' }>

export interface ArtifactActionsMenuInput {
	/** Artifact ID from database - required for cloud actions */
	readonly artifactId?: string | null | undefined
	/** File path relative to working directory */
	readonly filePath?: string | undefined
	readonly workingDirectory: string | null | undefined
	/** Artifact content for copy-contents action */
	readonly content?: string | undefined
	/** `onDelete` was given, `canDelete` is true and the caller has a destructive item to draw. */
	readonly showDelete?: boolean | undefined
}

const item = (value: ArtifactActionValue, label: string, destructive = false) =>
	ArtifactActionsMenuEntry.Item({ value, label, destructive })

// The menu's items and separators, in the order the React component drew them.
export const artifactActionsMenuEntries = (
	input: ArtifactActionsMenuInput,
): ReadonlyArray<ArtifactActionsMenuEntry> => {
	const { artifactId, content, showDelete } = input
	const hasCloudActions = hasArtifactCloudActions(artifactId)
	const hasFileActions = hasArtifactFileActions({
		localFilePath: artifactLocalFilePath(input.filePath),
		workingDirectory: input.workingDirectory,
	})
	const entries: ArtifactActionsMenuEntry[] = []
	if (content) {
		entries.push(item('copy-contents', 'Copy Contents'))
		if (hasCloudActions || hasFileActions) {
			entries.push(ArtifactActionsMenuEntry.Separator())
		}
	}
	if (artifactId) {
		entries.push(item('share', 'Share artifact'))
	}
	if (hasFileActions) {
		if (artifactId) {
			entries.push(ArtifactActionsMenuEntry.Separator())
		}
		entries.push(
			item('open-in-editor', 'Open in Editor'),
			item('copy-path', 'Copy Path'),
			item('copy-relative-path', 'Copy Relative Path'),
		)
	}
	if (showDelete) {
		entries.push(ArtifactActionsMenuEntry.Separator(), item('delete', 'Delete Artifact', true))
	}
	return entries
}

// The entries as the caller's own item and separator nodes. Each gets a key: items by value, separators by position.
export const ArtifactActionsMenuItems = <Item, Separator>(
	entries: ReadonlyArray<ArtifactActionsMenuEntry>,
	render: {
		readonly item: (entry: ArtifactActionItemEntry, key: string) => Item
		readonly separator: (key: string) => Separator
	},
): ReadonlyArray<Item | Separator> =>
	entries.map((entry, index) =>
		Predicate.isTagged(entry, 'Item') ? render.item(entry, entry.value) : render.separator(`separator-${index}`),
	)

// `handleCopyContents`.
const copyArtifactContents = (content: string | undefined): Effect.Effect<void> =>
	Effect.sync(() => {
		if (!content) {
			return
		}
		void copyToClipboard(content)
		toast.success('Contents copied to clipboard', { duration: 3000, closeButton: true })
	})

// What a picked entry does, other than `'delete'`, which is the caller's `onDelete`. Run it in a Command body.
export const runArtifactAction = (
	value: Exclude<ArtifactActionValue, 'delete'>,
	input: ArtifactActionsMenuInput & { readonly sharingSource: ArtifactSharingDialogSource },
): Effect.Effect<void> => {
	const target = {
		localFilePath: artifactLocalFilePath(input.filePath),
		workingDirectory: input.workingDirectory,
	}
	switch (value) {
		case 'copy-contents':
			return copyArtifactContents(input.content)
		case 'share':
			return input.artifactId
				? openSharingDialog({ artifactId: input.artifactId, source: input.sharingSource })
				: Effect.void
		case 'open-in-editor':
			// The hook was called without `isColocated`, so it counts as colocated.
			return openArtifactInEditor({ ...target, isColocated: undefined })
		case 'copy-path':
			return copyArtifactPath(target)
		case 'copy-relative-path':
			return copyArtifactRelativePath(target)
	}
}
