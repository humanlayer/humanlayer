import type { WorkspaceSpec } from '@humanlayer/schemas/effect/workspace'
import { FolderGit2 } from 'lucide-react'
import { useId } from 'react'

import { repositoryLocation, specRepositoryNames } from '@/minimalist/lib/repository-location'

/**
 * Asks where the task's repository is on a host that has never set the task up, such as when a
 * teammate set the task up on their own host. The host makes the task's worktrees from it.
 */
export function RepositoryLocationNotice({
	spec,
	hostName,
	value,
	onChange,
	disabled,
}: {
	spec: WorkspaceSpec
	hostName: string
	value: string
	onChange: (value: string) => void
	disabled: boolean
}) {
	const id = useId()
	const names = specRepositoryNames(spec)
	const single = names.length <= 1
	const invalid = value.trim() !== '' && repositoryLocation(value) === null
	return (
		<div className="notice repo-location" role="group" aria-labelledby={`${id}-title`}>
			<FolderGit2 className="i sm" strokeWidth={1.6} />
			<div className="body">
				<b id={`${id}-title`}>This task isn't set up on {hostName} yet</b>
				<div className="d">
					{single
						? `Enter the path to your ${names[0] ?? 'repository'} checkout on ${hostName}. The host creates the task's worktree from it.`
						: `Enter the directory on ${hostName} that holds ${names.join(', ')}. The host creates the task's worktrees from them.`}
				</div>
				<label className="repo-location-label" htmlFor={id}>
					{single ? 'Repository directory' : 'Directory containing repositories'}
				</label>
				<input
					id={id}
					className="sinput"
					value={value}
					placeholder={single ? `~/code/${names[0] ?? 'repository'}` : '~/code'}
					spellCheck={false}
					autoComplete="off"
					aria-invalid={invalid}
					disabled={disabled}
					onChange={(event) => onChange(event.target.value)}
				/>
				{invalid ? <div className="d">Enter an absolute path or one that starts with ~/.</div> : null}
			</div>
		</div>
	)
}
