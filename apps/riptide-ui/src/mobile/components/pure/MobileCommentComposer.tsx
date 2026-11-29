import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Predicate } from 'effect'
import { type FC, useId } from 'react'

import { MobileCommentComposer as MobileCommentComposerUi } from './MobileCommentComposer.ui'

export interface MobileCommentComposerProps {
	/** Controlled value — owned by the wrapper (which may persist it as a draft). */
	value: string
	onChange: (value: string) => void
	onSubmit: (contentText: string, contentJson: string) => void
	placeholder?: string
	ariaLabel?: string
	autoFocus?: boolean
	authorDisplayName?: string
	authorAvatarUrl?: string
	className?: string
}

/**
 * Notion-style single-row comment composer: avatar, borderless growing
 * textarea (16px to avoid iOS zoom-on-focus), and a send arrow that lights
 * up once there's content. No boxes, no separators.
 */
export const MobileCommentComposer: FC<MobileCommentComposerProps> = ({ onChange, onSubmit, ...props }) => {
	const islandKey = useId()
	return (
		<Island
			component={MobileCommentComposerUi}
			props={props}
			onEmit={(event) => {
				if (Predicate.isTagged(event, 'Changed')) {
					onChange(event.value)
					return
				}
				onSubmit(event.contentText, event.contentJson)
			}}
			islandKey={islandKey}
		/>
	)
}
