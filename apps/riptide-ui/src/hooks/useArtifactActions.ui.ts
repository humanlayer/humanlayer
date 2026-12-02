import { Effect } from 'effect'
import { toast } from 'sonner'

import { openFileInEditor } from '@/lib/file-opener'
import { openCloudUrl } from '@/lib/url-opener'
import { isTauri } from '@/lib/utils'
import { extractArtifactPath } from '@/utils/artifact-categorization'
import { getArtifactCloudUrl } from '@/utils/artifact-links'

// `useArtifactActions({ artifactId, taskId, filePath, isColocated })` as plain functions and Command bodies. The
// working directory is `localTaskArtifactDirectoryStream(taskId)` (from `./useLocalTaskArtifactDirectory.ui`): hold it
// in the Model and pass it in.

export function joinPath(basePath: string, relativePath: string): string {
	return `${basePath.replace(/\/+$/, '')}/${relativePath.replace(/^\/+/, '')}`
}

export interface ArtifactFileTarget {
	// From `artifactLocalFilePath(filePath)`.
	readonly localFilePath: string | undefined
	// The Model's copy of `localTaskArtifactDirectoryStream(taskId)`.
	readonly workingDirectory: string | null | undefined
}

// The hook's `localFilePath`: the path relative to the working directory.
export const artifactLocalFilePath = (filePath: string | undefined): string | undefined =>
	filePath ? (extractArtifactPath(filePath) ?? filePath) : undefined

// The hook's `hasCloudActions`.
export const hasArtifactCloudActions = (artifactId: string | null | undefined): boolean => !!artifactId

// The hook's `hasFileActions`.
export const hasArtifactFileActions = (target: ArtifactFileTarget): boolean =>
	!!target.localFilePath && !!target.workingDirectory

// What `useCopyToClipboard` does: `navigator.clipboard`, then a hidden textarea when that is missing or rejects.
export const copyToClipboard = async (text: string): Promise<void> => {
	try {
		if (navigator.clipboard?.writeText === undefined) {
			throw new Error('writeText not supported')
		}
		await navigator.clipboard.writeText(text)
	} catch {
		const textarea = document.createElement('textarea')
		textarea.value = text
		document.body.appendChild(textarea)
		textarea.select()
		document.execCommand('copy')
		document.body.removeChild(textarea)
	}
}

// `handleOpenInCloud`.
export const openArtifactInCloud = (artifactId: string | null | undefined): Effect.Effect<void> =>
	Effect.sync(() => {
		if (!artifactId) {
			return
		}
		openCloudUrl(getArtifactCloudUrl(artifactId))
	})

// `handleCopyCloudLink`.
export const copyArtifactCloudLink = (artifactId: string | null | undefined): Effect.Effect<void> =>
	Effect.sync(() => {
		if (!artifactId) {
			return
		}
		const url = getArtifactCloudUrl(artifactId)
		if (!url) {
			toast.error('Could not copy cloud link', {
				description: 'This build has no cloud address. Set VITE_PUBLIC_CLOUD_ORIGIN and rebuild.',
			})
			return
		}
		void copyToClipboard(url)
		toast.success('Cloud link copied to clipboard', { duration: 3000, closeButton: true })
	})

// `handleOpenInEditor`. `isColocated` is the hook's option: `undefined` counts as colocated.
export const openArtifactInEditor = (
	target: ArtifactFileTarget & { readonly isColocated: boolean | undefined },
): Effect.Effect<void> =>
	Effect.sync(() => {
		const { localFilePath, workingDirectory, isColocated } = target
		if (!localFilePath || !workingDirectory) {
			return
		}
		if (isTauri() && !(isColocated ?? true)) {
			void copyToClipboard(joinPath(workingDirectory, localFilePath))
			toast.success('Path copied to clipboard', { duration: 3000 })
			return
		}
		void openFileInEditor({ filePath: localFilePath, workingDir: workingDirectory })
	})

// `handleCopyPath`.
export const copyArtifactPath = (target: ArtifactFileTarget): Effect.Effect<void> =>
	Effect.sync(() => {
		const { localFilePath, workingDirectory } = target
		if (!localFilePath || !workingDirectory) {
			return
		}
		void copyToClipboard(joinPath(workingDirectory, localFilePath))
		toast.success('Path copied to clipboard', { duration: 3000, closeButton: true })
	})

// `handleCopyRelativePath`.
export const copyArtifactRelativePath = (target: ArtifactFileTarget): Effect.Effect<void> =>
	Effect.sync(() => {
		const { localFilePath, workingDirectory } = target
		if (!localFilePath || !workingDirectory) {
			return
		}
		void copyToClipboard(localFilePath)
		toast.success('Relative path copied to clipboard', { duration: 3000, closeButton: true })
	})
