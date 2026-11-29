import { Stream } from 'effect'

import { apiQueryStream } from '@/effect-ui/query.ui'

import { revisionBase } from './doc-diff'

// `useDocHistory(artifactId)`: its two `useState`s (`readingId`, `comparing`) are the consumer's Model fields; its three
// queries are these Streams (Model fields `opaque<QueryObserverResult<...>>()`), declared in Subscriptions keyed on the ids:
//   Subscription.make('doc-versions', [artifactId], (id) => docVersionsStream(id).pipe(Stream.map(ChangedVersions)))
//   Subscription.make('doc-version', [artifactId, readingId], (id, version) => docVersionStream(id, version, true).pipe(...))
//   base = revisionBase(versions.archived), and the compared version streams with `enabled: comparing` and `base?.id ?? null`.
// `old` is the read result's `data`, `oldFailed` its `isError`, `oldLoading` is `readingId !== null && isPending`, and
// `comparing` is `comparing && base !== null`.
export const docVersionsStream = (artifactId: string) =>
	apiQueryStream((api) => ({
		...api.queryClient.artifacts.versions.list.queryOptions({ input: { artifactId }, context: { silent: true } }),
		retry: false,
	}))

export const docVersionStream = (artifactId: string, versionId: string | null, enabled: boolean) =>
	apiQueryStream((api) => ({
		...api.queryClient.artifacts.versions.get.queryOptions({
			input: { artifactId, versionId: versionId ?? '' },
			context: { silent: true },
		}),
		enabled: enabled && versionId !== null,
		retry: false,
	}))

type Versions = Stream.Success<ReturnType<typeof docVersionsStream>>['data']

// What "Show changes" compares against: null until there is an earlier version.
export const docHistoryBase = (versions: Versions) => (versions ? revisionBase(versions.archived) : null)
