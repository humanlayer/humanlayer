'use client'

import type { LearnQuestion } from '@humanlayer/db/zodschemas/learn-questions'
import type { FC } from 'react'
import { Island } from '../effect-ui/Island'
import { LearnWidget as LearnWidgetUi } from './learn-widget.ui'

export interface LearnWidgetProps {
	questions: LearnQuestion[]
}

export const LearnWidget: FC<LearnWidgetProps> = ({ questions }) => (
	<Island component={LearnWidgetUi} props={{ questions }} />
)
