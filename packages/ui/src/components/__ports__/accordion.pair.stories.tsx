import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../accordion'
import { AccordionPairDemo } from './accordion.pair.ui'

const meta = { title: 'Ports/Accordion', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const items = [
  { value: 'one', title: 'First section', body: 'Body of the first section.' },
  { value: 'two', title: 'Second section', body: 'Body of the second section.' },
  { value: 'three', title: 'Third section', body: 'Body of the third section.' },
]

const ReactItems = () =>
  items.map((entry) => (
    <AccordionItem key={entry.value} value={entry.value} className="px-2">
      <AccordionTrigger>{entry.title}</AccordionTrigger>
      <AccordionContent>{entry.body}</AccordionContent>
    </AccordionItem>
  ))

export const ReactSingleClosed: Story = {
  render: () => (
    <Accordion type="single" collapsible className="w-80 border border-border bg-card font-mono">
      <ReactItems />
    </Accordion>
  ),
}
export const PortSingleClosed: Story = {
  render: () => <Island component={AccordionPairDemo} props={{ type: 'single', collapsible: true }} />,
}
export const ReactSingleOpen: Story = {
  render: () => (
    <Accordion type="single" collapsible defaultValue="two" className="w-80 border border-border bg-card font-mono">
      <ReactItems />
    </Accordion>
  ),
}
export const PortSingleOpen: Story = {
  render: () => <Island component={AccordionPairDemo} props={{ type: 'single', collapsible: true, defaultValue: 'two' }} />,
}
export const ReactMultiple: Story = {
  render: () => (
    <Accordion type="multiple" defaultValue={['one', 'three']} className="w-80 border border-border bg-card font-mono">
      <ReactItems />
    </Accordion>
  ),
}
export const PortMultiple: Story = {
  render: () => (
    <Island component={AccordionPairDemo} props={{ type: 'multiple', defaultValue: ['one', 'three'] }} />
  ),
}
export const ReactDisabled: Story = {
  render: () => (
    <Accordion type="single" collapsible disabled className="w-80 border border-border bg-card font-mono">
      <ReactItems />
    </Accordion>
  ),
}
export const PortDisabled: Story = {
  render: () => <Island component={AccordionPairDemo} props={{ type: 'single', collapsible: true, disabled: true }} />,
}
