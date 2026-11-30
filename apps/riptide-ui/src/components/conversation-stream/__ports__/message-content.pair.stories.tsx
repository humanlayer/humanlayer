import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { AssistantMessageContent } from '../AssistantMessageContent'
import { UserMessageContent } from '../UserMessageContent'
import { AssistantMessageContentDemo, UserMessageContentDemo } from './message-content.pair.ui'

const meta = {
	title: 'Ports/MessageContent',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="w-[640px] bg-background p-4 text-foreground">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const MARKDOWN = `Here is the **plan**:

- read the reducers
- port \`WorkingBlockRow\`
- run the gate

1. first
2. second

\`\`\`ts
const answer = 42
\`\`\`

A closing line.
Kept on the next line.`

const THINKING_TAGGED = '<thinking>Weighing the options</thinking>\n\nThe answer is **yes**.'
const XML = 'Run <command>bun run check</command> and read the output.'
const USER = 'Please look at the **failing** test and fix it.\nThe second line stays a line.'
const SENDER = { displayName: 'Ada Lovelace', initials: 'AL' }
const MENTION = 'Review @.humanlayer/tasks/ENG-1234-plan/plan.md before you start.'

const assistant = (props: { content: string; isThinking?: boolean; streaming?: boolean }) => ({
	react: { render: () => <AssistantMessageContent {...props} /> } satisfies Story,
	port: {
		render: () => <Island component={AssistantMessageContentDemo} props={props} islandKey="assistant-message" />,
	} satisfies Story,
})

const user = (props: {
	content: string
	sender?: { displayName: string; initials: string; profilePictureUrl?: string }
	truncate?: boolean
}) => ({
	react: { render: () => <UserMessageContent {...props} sender={props.sender} /> } satisfies Story,
	port: {
		render: () => (
			<Island
				component={UserMessageContentDemo}
				props={{ ...props, sender: props.sender }}
				islandKey="user-message"
			/>
		),
	} satisfies Story,
})

const plain = assistant({ content: MARKDOWN })
const thinkingTags = assistant({ content: THINKING_TAGGED })
const thinking = assistant({ content: '', isThinking: true })
const thinkingText = assistant({ content: 'Reading the files first', isThinking: true })
const streaming = assistant({ content: MARKDOWN, streaming: true })
const xml = assistant({ content: XML })
const userPlain = user({ content: USER, sender: undefined })
const userSender = user({ content: USER, sender: SENDER })
const userTruncated = user({ content: `${USER}\nA third line\nA fourth line`, sender: SENDER, truncate: true })
const userMention = user({ content: MENTION, sender: undefined })

export const ReactAssistantMarkdown: Story = plain.react
export const PortAssistantMarkdown: Story = plain.port
export const ReactAssistantThinkingTags: Story = thinkingTags.react
export const PortAssistantThinkingTags: Story = thinkingTags.port
export const ReactAssistantThinkingEmpty: Story = thinking.react
export const PortAssistantThinkingEmpty: Story = thinking.port
export const ReactAssistantThinkingText: Story = thinkingText.react
export const PortAssistantThinkingText: Story = thinkingText.port
export const ReactAssistantStreaming: Story = streaming.react
export const PortAssistantStreaming: Story = streaming.port
export const ReactAssistantXml: Story = xml.react
export const PortAssistantXml: Story = xml.port
export const ReactUserPlain: Story = userPlain.react
export const PortUserPlain: Story = userPlain.port
export const ReactUserSender: Story = userSender.react
export const PortUserSender: Story = userSender.port
export const ReactUserTruncated: Story = userTruncated.react
export const PortUserTruncated: Story = userTruncated.port
export const ReactUserMention: Story = userMention.react
export const PortUserMention: Story = userMention.port
