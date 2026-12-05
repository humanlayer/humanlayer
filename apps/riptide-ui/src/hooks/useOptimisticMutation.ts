import type { Transaction } from '@tanstack/react-db'
import { Effect } from 'effect'

// `useOptimisticMutation(action).mutateAsync(vars)` as an Effect for a Command body: the optimistic action runs
// at once and the Effect finishes with its transaction once the transaction is persisted (it fails with the
// persistence error). The hook's `onSuccess` / `onError` / `onSettled` options become the Command's own handling
// of the result: map both channels with `Effect.match`.
export const optimisticMutation = <TVariables, TError = Error>(
	optimisticAction: (variables: TVariables) => Transaction,
	variables: TVariables,
): Effect.Effect<Transaction, TError> =>
	Effect.tryPromise({
		try: async () => {
			const tx = optimisticAction(variables)
			await tx.isPersisted.promise
			return tx
		},
		// SAFETY: the transaction's persistence promise rejects with the caller's TError.
		catch: (error) => error as TError,
	})
