import type { GetGitHubStatusOutput } from '@humanlayer/riptide-api-contract/api/integrations/github/get-status'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Stream } from 'effect'

import { apiQueryStream } from '@/effect-ui/query.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

// `useGitHubStatus()` as a Stream of its value: null while the answer is not in, it failed, or the GitHub tab experiment is off.
//   Subscription.make('github-status', gitHubStatusStream().pipe(Stream.map(ChangedGitHubStatus)))
export const gitHubStatusStream = (): Stream.Stream<GetGitHubStatusOutput | null> =>
	zustandStream(useSettingsStore, (state) => state.githubPrPanelEnabled).pipe(
		Stream.switchMap((enabled) =>
			apiQueryStream(({ queryClient }) => ({
				...queryClient.integrations.github.getStatus.queryOptions({ input: {}, context: { silent: true } }),
				enabled,
				retry: false,
				staleTime: 60_000,
				refetchOnWindowFocus: true,
			})).pipe(Stream.map((query) => (enabled ? (query.data ?? null) : null))),
		),
		Stream.changes,
	)
