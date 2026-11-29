import { Island } from '@humanlayer/ui/effect-ui/Island'

import { TaskDiffReviewMarksPruner as TaskDiffReviewMarksPrunerUi } from './TaskDiffReviewMarksPruner.ui'

/**
 * Drops saved diff review marks for tasks archived from another device or the CLI. Archive
 * actions in this app clear their own task; this catches the rest once the synced task list
 * loads. Renders nothing.
 */
export function TaskDiffReviewMarksPruner() {
	return <Island component={TaskDiffReviewMarksPrunerUi} props={{}} />
}
