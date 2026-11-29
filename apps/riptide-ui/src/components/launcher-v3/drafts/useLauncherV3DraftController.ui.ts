import type { LauncherV3DraftPersistence } from '@/modules/launcher-v3/launcher-v3-drafts'

import { createLauncherV3DraftLifecycle, type LauncherV3DraftController } from './useLauncherV3DraftController'

// The hook was `useState(() => controller)`: build the controller once, in a component's `init`, and keep it in the Model with `opaque<LauncherV3DraftController>()`.
export const createLauncherV3DraftController = ({
	initialDraftId,
	initialUploadBound = false,
	persistence,
}: {
	initialDraftId?: string | undefined
	initialUploadBound?: boolean | undefined
	persistence: LauncherV3DraftPersistence
}): LauncherV3DraftController => ({
	lifecycle: createLauncherV3DraftLifecycle({
		initialId: initialDraftId,
		initialUploadBound,
		initialLaunchIdentity: initialDraftId
			? (persistence.readLaunchIdentity(initialDraftId) ?? undefined)
			: undefined,
		persistence,
	}),
	persistence,
})
