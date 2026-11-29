import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { isHtmlFile } from '@humanlayer/ui/lib/file-types'
import { resolveArtifactSubpath, rewriteRelativeAssets } from '@humanlayer/ui/lib/html-artifact-assets'

import { SyncBridge } from '@/effect-ui/bridge-keys'
import { apiQueryStream, readQueryClient } from '@/effect-ui/query.ui'
import { artifactDownloadUrlQueryOptions } from '@/hooks/live-queries/artifact-download-url-query'

const DOWNLOAD_URL_STALE_TIME_MS = 4 * 60 * 60 * 1000

export interface HtmlArtifactDocumentInput {
	readonly artifactId?: string | null
	readonly fileName?: string
	readonly imageUrl?: string | null
	readonly storageType?: string
	// `iframeRenderKey?.toString() ?? null`
	readonly iframeRenderKey: string | null
}

// Every S3 artifact is served from its own presigned URL, so a relative
// <link>/<script>/<img> inside an HTML artifact 403s unless it is rewritten
// to the sibling artifact's presigned URL first.
//
// `useHtmlArtifactDocument` as a Stream of its `useQuery` result (schema: `opaque<QueryObserverResult<string | null>>()`).
// The hook's result is `htmlArtifactDocumentEnabled(input) ? (result.data ?? null) : null`. Key the Subscription on the primitives:
//   Subscription.make('htmlArtifactDocument', [artifactId, imageUrl, storageType, fileName, iframeRenderKey], (...) =>
//     htmlArtifactDocumentStream(input).pipe(Stream.map((result) => Message.ChangedDocument({ result }))))
export const htmlArtifactDocumentEnabled = ({
	artifactId,
	fileName,
	imageUrl,
	storageType,
}: Pick<HtmlArtifactDocumentInput, 'artifactId' | 'fileName' | 'imageUrl' | 'storageType'>): boolean =>
	Boolean(artifactId && imageUrl && storageType === 's3' && isHtmlFile(fileName ?? ''))

export const htmlArtifactDocumentStream = (input: HtmlArtifactDocumentInput) => {
	const { artifactId, imageUrl, iframeRenderKey } = input
	return apiQueryStream((api) => ({
		queryKey: ['html-artifact-document', artifactId, imageUrl, iframeRenderKey],
		enabled: htmlArtifactDocumentEnabled(input),
		staleTime: Infinity,
		retry: false,
		queryFn: async (): Promise<string | null> => {
			if (!artifactId || !imageUrl) {
				return null
			}
			const sync = readBridge(SyncBridge)
			if (sync === null) {
				return null
			}
			const { artifactsMetadataCollection } = sync
			const source = artifactsMetadataCollection.get(artifactId)
			if (!source?.task_id) {
				return null
			}

			const response = await fetch(imageUrl)
			if (!response.ok) {
				return null
			}
			const html = await response.text()

			const { html: rewritten, rewrittenCount } = await rewriteRelativeAssets(html, async (reference) => {
				const siblingFileName = resolveArtifactSubpath(source.file_name, reference)
				if (!siblingFileName) {
					return null
				}
				const sibling = artifactsMetadataCollection.toArray.find(
					(artifact) =>
						artifact.task_id === source.task_id &&
						artifact.file_name === siblingFileName &&
						!artifact.is_deleted &&
						artifact.storage_type === 's3',
				)
				if (!sibling) {
					return null
				}
				const { downloadUrl } = await readQueryClient().fetchQuery({
					...artifactDownloadUrlQueryOptions(api.queryClient, sibling),
					staleTime: DOWNLOAD_URL_STALE_TIME_MS,
					retry: false,
				})
				return downloadUrl
			})

			return rewrittenCount > 0 ? rewritten : null
		},
	}))
}
