import type { Meta, StoryObj } from '@storybook/react'
import { useState } from 'react'

import { Island } from '../../effect-ui/Island'
import { AutoAdvanceAccordion } from '../auto-advance-accordion'
import { AutoAdvanceAccordionPairDemo } from './auto-advance-accordion.pair.ui'

const meta = { title: 'Ports/AutoAdvanceAccordion', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const ReactDemo = ({ defaultOpen }: { defaultOpen?: boolean }) => {
  const [questions, setQuestions] = useState(true)
  const [research, setResearch] = useState(false)
  return (
    <div className="w-96 p-4">
      <AutoAdvanceAccordion
        questionsToResearchEnabled={questions}
        onQuestionsToResearchChange={setQuestions}
        researchToDesignEnabled={research}
        onResearchToDesignChange={setResearch}
        defaultOpen={defaultOpen}
      />
    </div>
  )
}

export const ReactClosed: Story = { render: () => <ReactDemo /> }
export const PortClosed: Story = { render: () => <Island component={AutoAdvanceAccordionPairDemo} props={{}} /> }
export const ReactOpen: Story = { render: () => <ReactDemo defaultOpen /> }
export const PortOpen: Story = {
  render: () => <Island component={AutoAdvanceAccordionPairDemo} props={{ defaultOpen: true }} />,
}
