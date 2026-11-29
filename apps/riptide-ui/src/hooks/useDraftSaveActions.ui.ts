import type { AnyRouter } from '@tanstack/react-router'
import { Effect } from 'effect'

import type { NewTaskFormV2Input } from '@/components/NewTaskFormV2'

import {
	type DraftSaveAction,
	draftSaveActionFor,
	saveDraft,
	type UseDraftSaveActionsParams,
} from './useDraftSaveActions'

// `useDraftSaveActions` as plain functions over the form's values (what `form.getValues()` returned) and Commands.
// The decision and the save are the hook's own (`draftSaveActionFor`, `saveDraft`), so there is one copy of each.

// `shouldPromptToSaveDraft()`: call it in `update` with the current values.
export const shouldPromptToSaveDraft = (values: NewTaskFormV2Input, draftId: string | undefined): DraftSaveAction =>
	draftSaveActionFor(values, draftId)

// `handleSaveDraft()`: a Command body. Creates the draft or updates `draftId`, then toasts, as the hook did.
export const saveDraftEffect = (
	input: Pick<
		UseDraftSaveActionsParams,
		'draftId' | 'displaySlug' | 'taskActions' | 'userId' | 'dbOrganizationId' | 'githubRepository'
	> & { readonly values: NewTaskFormV2Input },
): Effect.Effect<void> => Effect.sync(() => saveDraft(input))

// `handleDiscardDraft()`: a Command body that navigates back without saving.
export const discardDraftEffect = (router: AnyRouter): Effect.Effect<void> =>
	Effect.sync(() => {
		router.history.back()
	})
