import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../tabs'
import { TabsPairDemo } from './tabs.pair.ui'

const meta = { title: 'Ports/Tabs', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const ReactTabs = ({ variant, value }: { variant?: 'boxed' | 'underline'; value: string }) => (
  <Tabs defaultValue={value} className="w-96">
    <TabsList variant={variant}>
      <TabsTrigger value="account">Account</TabsTrigger>
      <TabsTrigger value="password">Password</TabsTrigger>
      <TabsTrigger value="billing" disabled>
        Billing
      </TabsTrigger>
    </TabsList>
    <TabsContent value="account">Account settings panel.</TabsContent>
    <TabsContent value="password">Password settings panel.</TabsContent>
    <TabsContent value="billing">Billing panel.</TabsContent>
  </Tabs>
)

export const ReactBoxed: Story = { render: () => <ReactTabs value="account" /> }
export const PortBoxed: Story = {
  render: () => <Island component={TabsPairDemo} props={{ defaultValue: 'account' }} />,
}
export const ReactBoxedSecond: Story = { render: () => <ReactTabs value="password" /> }
export const PortBoxedSecond: Story = {
  render: () => <Island component={TabsPairDemo} props={{ defaultValue: 'password' }} />,
}
export const ReactUnderline: Story = { render: () => <ReactTabs variant="underline" value="account" /> }
export const PortUnderline: Story = {
  render: () => <Island component={TabsPairDemo} props={{ variant: 'underline', defaultValue: 'account' }} />,
}
export const ReactControlled: Story = {
  render: () => (
    <Tabs value="password" className="w-96">
      <TabsList>
        <TabsTrigger value="account">Account</TabsTrigger>
        <TabsTrigger value="password">Password</TabsTrigger>
        <TabsTrigger value="billing" disabled>
          Billing
        </TabsTrigger>
      </TabsList>
      <TabsContent value="account">Account settings panel.</TabsContent>
      <TabsContent value="password">Password settings panel.</TabsContent>
      <TabsContent value="billing">Billing panel.</TabsContent>
    </Tabs>
  ),
}
export const PortControlled: Story = {
  render: () => <Island component={TabsPairDemo} props={{ value: 'password' }} />,
}
