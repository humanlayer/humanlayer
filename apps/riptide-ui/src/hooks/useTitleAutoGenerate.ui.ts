import { Stream } from 'effect'

import { apiQueryStream } from '@/effect-ui/query.ui'

export interface TitleAutoGenerateState {
	readonly isGeneratingTitle: boolean
	readonly generatedTitle: string | null
}

// `useTitleAutoGenerate(input)` as a Stream of its state; key the Subscription on the three primitives
// (`debouncedDescription ?? null`).
export const titleAutoGenerateStream = ({
	watchedMode,
	debouncedDescription,
	nameManuallyEdited,
}: {
	watchedMode: string
	debouncedDescription: string | undefined
	nameManuallyEdited: boolean
}): Stream.Stream<TitleAutoGenerateState> => {
	const trimmedDescription = debouncedDescription?.trim() ?? ''
	return apiQueryStream(({ queryClient: api }) => ({
		...api.ai.generateTitle.queryOptions({
			input: { text: trimmedDescription },
			context: { silent: true },
		}),
		enabled: watchedMode === 'structured' && trimmedDescription.length >= 10 && !nameManuallyEdited,
	})).pipe(
		Stream.map((query) => ({
			isGeneratingTitle: query.isFetching,
			generatedTitle: query.data?.title ?? null,
		})),
	)
}
