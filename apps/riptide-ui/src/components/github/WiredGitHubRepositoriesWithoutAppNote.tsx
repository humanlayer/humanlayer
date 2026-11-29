import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { FC } from 'react'

import { WiredGitHubRepositoriesWithoutAppNote as WiredGitHubRepositoriesWithoutAppNoteUi } from './WiredGitHubRepositoriesWithoutAppNote.ui'

export const WiredGitHubRepositoriesWithoutAppNote: FC<{ repositories: readonly string[]; isAdmin: boolean }> = ({
	repositories,
	isAdmin,
}) => <Island component={WiredGitHubRepositoriesWithoutAppNoteUi} props={{ repositories, isAdmin }} />
