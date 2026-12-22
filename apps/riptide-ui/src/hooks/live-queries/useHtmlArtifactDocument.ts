import { isHtmlFile } from '@humanlayer/ui/lib/file-types'
import { collectRelativeAssetReferences, rewriteRelativeAssets } from '@humanlayer/ui/lib/html-artifact-assets'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Key } from 'react'

import { useSync } from '@/components/providers/SyncProvider'
import { artifactDownloadUrlQueryOptions } from '@/hooks/live-queries/artifact-download-url-query'
import { useSharedFolders } from '@/hooks/live-queries/useSharedFolders'
import { findHtmlAsset } from '@/lib/find-artifact'
import { useRiptideApi } from '@/orpc/client'

const DOWNLOAD_URL_STALE_TIME_MS = 4 * 60 * 60 * 1000

interface HtmlArtifactDocumentParams {
	artifactId?: string | null
	fileName?: string
	imageUrl?: string | null
	storageType?: string
	iframeRenderKey?: Key
}

// Every S3 artifact is served from its own presigned URL, so a relative
// <link>/<script>/<img> inside an HTML artifact 403s unless it is rewritten
// to the sibling artifact's presigned URL first. A page can also use the files
// in a folder that another task shares with the page's task.
export function useHtmlArtifactDocument({
	artifactId,
	fileName,
	imageUrl,
	storageType,
	iframeRenderKey,
}: HtmlArtifactDocumentParams): string | null {
	const { artifactsMetadataCollection } = useSync()
	const { queryClient: api } = useRiptideApi()
	const tanstackQueryClient = useQueryClient()

	const enabled = Boolean(artifactId && imageUrl && storageType === 's3' && isHtmlFile(fileName ?? ''))

	const page = enabled && artifactId ? artifactsMetadataCollection.get(artifactId) : undefined
	const sharedAssets = useSharedFolders(page?.task_id ?? undefined)
		.flatMap((folder) => folder.artifacts)
		.filter((artifact) => artifact.storage_type === 's3')

	const { data: html } = useQuery({
		queryKey: ['html-artifact-source', artifactId, imageUrl, iframeRenderKey?.toString() ?? null],
		enabled,
		staleTime: Infinity,
		retry: false,
		queryFn: async (): Promise<string | null> => {
			if (!imageUrl) return null
			const response = await fetch(imageUrl)
			return response.ok ? response.text() : null
		},
	})
	// Only the shared files the page uses: a change to any other file in a shared folder would reload the
	// page, and it would lose its scroll and state.
	const usedSharedAssets =
		html && page
			? [
					...new Set(
						collectRelativeAssetReferences(html).flatMap(
							(reference) => findHtmlAsset(sharedAssets, page, reference) ?? [],
						),
					),
				]
			: []

	const { data } = useQuery({
		queryKey: [
			'html-artifact-document',
			artifactId,
			imageUrl,
			iframeRenderKey?.toString() ?? null,
			// The folders can arrive after the page, and the page needs them when they do.
			...usedSharedAssets.map((asset) => [asset.id, asset.file_name, String(asset.last_updated_at)]),
		],
		enabled: enabled && html != null,
		staleTime: Infinity,
		retry: false,
		queryFn: async (): Promise<string | null> => {
			if (!artifactId || !html) return null
			const source = artifactsMetadataCollection.get(artifactId)
			if (!source?.task_id) return null

			const siblings = artifactsMetadataCollection.toArray.filter(
				(artifact) =>
					artifact.task_id === source.task_id && !artifact.is_deleted && artifact.storage_type === 's3',
			)
			const { html: rewritten, rewrittenCount } = await rewriteRelativeAssets(html, async (reference) => {
				const sibling = findHtmlAsset([...siblings, ...sharedAssets], source, reference)
				if (!sibling) return null
				const { downloadUrl } = await tanstackQueryClient.fetchQuery({
					...artifactDownloadUrlQueryOptions(api, sibling),
					staleTime: DOWNLOAD_URL_STALE_TIME_MS,
					retry: false,
				})
				return downloadUrl
			})

			return rewrittenCount > 0 ? rewritten : null
		},
	})

	return enabled ? (data ?? null) : null
}
