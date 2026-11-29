import { Island } from '@humanlayer/ui/effect-ui/Island'

import { LauncherIdentity as LauncherIdentityUi, LauncherIdentityEvents } from './LauncherIdentity.ui'

export interface LauncherIdentityProps {
	title: string
	slug: string
	generating: boolean
	disabled?: boolean
	onTitleChange: (value: string) => void
	onTitleBlur: () => void
	onSlugChange: (value: string) => void
	onSlugBlur: () => void
}

/**
 * Inline task identity: the generated or manual title and dimmed slug on one
 * line, each clickable to edit in place. Hidden until a value or generation
 * feedback exists.
 */
export function LauncherIdentity({
	title,
	slug,
	generating,
	disabled = false,
	onTitleChange,
	onTitleBlur,
	onSlugChange,
	onSlugBlur,
}: LauncherIdentityProps) {
	return (
		<Island
			component={LauncherIdentityUi}
			props={{ title, slug, generating, disabled }}
			onEmit={(event) =>
				LauncherIdentityEvents.match(event, {
					UpdatedTitle: (e) => onTitleChange(e.value),
					BlurredTitle: () => onTitleBlur(),
					UpdatedSlug: (e) => onSlugChange(e.value),
					BlurredSlug: () => onSlugBlur(),
				})
			}
		/>
	)
}
