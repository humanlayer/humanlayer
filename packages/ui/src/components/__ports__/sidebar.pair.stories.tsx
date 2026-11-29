import type { Meta, StoryObj } from '@storybook/react'
import { Inbox, Search, Settings } from 'lucide-react'

import { Island } from '../../effect-ui/Island'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarRail,
  SidebarSeparator,
  SidebarTrigger,
} from '../sidebar'
import { SidebarPairDemo } from './sidebar.pair.ui'

const meta = { title: 'Ports/Sidebar', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

type Options = {
  defaultOpen?: boolean
  side?: 'left' | 'right'
  variant?: 'sidebar' | 'floating' | 'inset'
  collapsible?: 'offcanvas' | 'icon' | 'none'
}

const ReactSidebar = ({ defaultOpen, side, variant, collapsible }: Options) => (
  <SidebarProvider defaultOpen={defaultOpen}>
    <Sidebar side={side} variant={variant} collapsible={collapsible}>
      <SidebarHeader>Header</SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Application</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton isActive tooltip="Search">
                  <Search />
                  <span>Search</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton tooltip="Inbox">
                  <Inbox />
                  <span>Inbox</span>
                </SidebarMenuButton>
                <SidebarMenuBadge>12</SidebarMenuBadge>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton variant="outline" size="sm">
                  <Settings />
                  <span>Settings</span>
                </SidebarMenuButton>
                <SidebarMenuAction showOnHover>+</SidebarMenuAction>
                <SidebarMenuSub>
                  <SidebarMenuSubItem>
                    <SidebarMenuSubButton isActive>Profile</SidebarMenuSubButton>
                  </SidebarMenuSubItem>
                  <SidebarMenuSubItem>
                    <SidebarMenuSubButton size="sm">Billing</SidebarMenuSubButton>
                  </SidebarMenuSubItem>
                </SidebarMenuSub>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarSeparator />
      </SidebarContent>
      <SidebarFooter>Footer</SidebarFooter>
      <SidebarRail />
    </Sidebar>
    <SidebarInset>
      <header className="flex h-12 items-center gap-2 border-b px-2">
        <SidebarTrigger />
        Content
      </header>
      <div className="p-4">
        <SidebarMenuSkeleton showIcon />
      </div>
    </SidebarInset>
  </SidebarProvider>
)

// The skeleton's width is random, so a pair would differ by it: draw it from a fixed Math.random.
const withFixedRandom = (render: () => React.ReactNode) => {
  Math.random = () => 0.5
  return render()
}

export const ReactExpanded: Story = { render: () => withFixedRandom(() => <ReactSidebar />) }
export const PortExpanded: Story = {
  render: () => withFixedRandom(() => <Island component={SidebarPairDemo} props={{}} />),
}
export const ReactIcon: Story = {
  render: () => withFixedRandom(() => <ReactSidebar collapsible="icon" defaultOpen={false} />),
}
export const PortIcon: Story = {
  render: () =>
    withFixedRandom(() => <Island component={SidebarPairDemo} props={{ collapsible: 'icon', defaultOpen: false }} />),
}
export const ReactFloatingRight: Story = {
  render: () => withFixedRandom(() => <ReactSidebar side="right" variant="floating" />),
}
export const PortFloatingRight: Story = {
  render: () =>
    withFixedRandom(() => <Island component={SidebarPairDemo} props={{ side: 'right', variant: 'floating' }} />),
}
