import type { Meta, StoryObj } from '@storybook/react'
import type { Content } from '@tiptap/core'

import { Island } from '../../effect-ui/Island'
import { RichTextEditor, type SlashCommand } from '../rich-text-editor'
import { RichTextEditor as RichTextEditorUi } from '../rich-text-editor.ui'

const meta = { title: 'Ports/RichTextEditor', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const COMMANDS: SlashCommand[] = [
  { name: '/help', source: 'global' },
  { name: '/research', source: 'local' },
  { name: '/progress-report', source: 'local', description: 'Produce a cycle status report' },
]

const PARAGRAPH: Content = {
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Please implement a new feature that adds dark mode support.' }] },
  ],
}

const MENTIONS: Content = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [
        { type: 'mention', attrs: { id: '/research', label: '/research' } },
        { type: 'text', text: ' read ' },
        { type: 'file-mention', attrs: { id: 'src/index.ts', label: 'src/index.ts', isDirectory: false, isArtifact: false } },
        { type: 'text', text: ' and ' },
        { type: 'file-mention', attrs: { id: 'src/', label: 'src/', isDirectory: true, isArtifact: false } },
        { type: 'text', text: ' and ' },
        { type: 'file-mention', attrs: { id: 'plan.md', label: 'plan.md', isDirectory: false, isArtifact: true } },
      ],
    },
  ],
}

const frame = (children: React.ReactNode) => <div className="w-[500px] p-4">{children}</div>

export const ReactEmpty: Story = {
  render: () =>
    frame(
      <RichTextEditor value={null} onChange={noop} placeholder="What would you like to build?" slashCommands={COMMANDS} />,
    ),
}

export const PortEmpty: Story = {
  render: () =>
    frame(
      <Island
        component={RichTextEditorUi}
        props={{ value: null, placeholder: 'What would you like to build?', slashCommands: COMMANDS }}
      />,
    ),
}

export const ReactContent: Story = {
  render: () => frame(<RichTextEditor value={PARAGRAPH} onChange={noop} slashCommands={COMMANDS} />),
}

export const PortContent: Story = {
  render: () =>
    frame(<Island component={RichTextEditorUi} props={{ value: PARAGRAPH, slashCommands: COMMANDS }} />),
}

export const ReactMentions: Story = {
  render: () => frame(<RichTextEditor value={MENTIONS} onChange={noop} slashCommands={COMMANDS} />),
}

export const PortMentions: Story = {
  render: () =>
    frame(<Island component={RichTextEditorUi} props={{ value: MENTIONS, slashCommands: COMMANDS }} />),
}

export const ReactDisabled: Story = {
  render: () => frame(<RichTextEditor value={null} onChange={noop} disabled placeholder="Editor is disabled" />),
}

export const PortDisabled: Story = {
  render: () =>
    frame(<Island component={RichTextEditorUi} props={{ value: null, disabled: true, placeholder: 'Editor is disabled' }} />),
}

export const ReactAriaLabelClass: Story = {
  render: () =>
    frame(
      <RichTextEditor value={PARAGRAPH} onChange={noop} ariaLabel="Response" className="max-h-[25vh] bg-muted" />,
    ),
}

export const PortAriaLabelClass: Story = {
  render: () =>
    frame(
      <Island
        component={RichTextEditorUi}
        props={{ value: PARAGRAPH, ariaLabel: 'Response', class: 'max-h-[25vh] bg-muted' }}
      />,
    ),
}

export const ReactAutoFocus: Story = {
  render: () =>
    frame(<RichTextEditor value={null} onChange={noop} autoFocus="end" placeholder="Focused on render" />),
}

export const PortAutoFocus: Story = {
  render: () =>
    frame(<Island component={RichTextEditorUi} props={{ value: null, autoFocus: 'end', placeholder: 'Focused on render' }} />),
}
