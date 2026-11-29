import type { Meta, StoryObj } from '@storybook/react-vite'
import { Island } from '../../effect-ui/Island'
import { HotkeyPlaygroundFrame, PlaygroundControls } from '../hotkey-playground'
import { HotkeyPlaygroundCases, HotkeyPlaygroundPair } from './hotkey-playground.pair.ui'

const meta = {
  title: 'Ports/HotkeyPlayground',
  parameters: { layout: 'centered' },
  decorators: [
    (Story) => (
      <div className="w-[900px] p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

const react = (key: keyof typeof HotkeyPlaygroundCases): Story => ({
  render: () => (
    <div className="max-w-4xl space-y-2">
      <PlaygroundControls state={HotkeyPlaygroundCases[key]} />
      <HotkeyPlaygroundFrame state={HotkeyPlaygroundCases[key]} />
    </div>
  ),
})

const port = (key: keyof typeof HotkeyPlaygroundCases): Story => ({
  render: () => <Island component={HotkeyPlaygroundPair} props={{ state: HotkeyPlaygroundCases[key] }} />,
})

export const ReactInitial = react('Initial')
export const PortInitial = port('Initial')
export const ReactNavExpanded = react('NavExpanded')
export const PortNavExpanded = port('NavExpanded')
export const ReactRightPane = react('RightPane')
export const PortRightPane = port('RightPane')
export const ReactInputFocused = react('InputFocused')
export const PortInputFocused = port('InputFocused')
export const ReactSidebarHidden = react('SidebarHidden')
export const PortSidebarHidden = port('SidebarHidden')
export const ReactRestarted = react('Restarted')
export const PortRestarted = port('Restarted')
export const ReactDone = react('Done')
export const PortDone = port('Done')
