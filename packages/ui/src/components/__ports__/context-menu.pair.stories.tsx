import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '../context-menu'
import { ContextMenuPairDemo } from './context-menu.pair.ui'

const meta = { title: 'Ports/ContextMenu', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

// The gate cannot right-click: a play function sends the same contextmenu event to both versions.
const rightClick = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  // The port's Island mounts a tick after the story renders.
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const trigger = canvasElement.querySelector('[data-slot="context-menu-trigger"]')
    if (trigger !== null) {
      trigger.dispatchEvent(
        new PointerEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          button: 2,
          clientX: 160,
          clientY: 120,
          pointerType: 'mouse',
        }),
      )
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

const wait = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds))

// The submenu opens from the keyboard: focus its trigger and press ArrowRight.
const openSubmenu = async (context: { canvasElement: HTMLElement }) => {
  await rightClick(context)
  await wait(300)
  const subTrigger = document.querySelector<HTMLElement>('[data-slot="context-menu-sub-trigger"]')
  subTrigger?.focus()
  subTrigger?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
  await wait(300)
}

const content = (submenu: boolean) => (
  <div className="p-24">
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <button type="button" className="rounded-md border px-6 py-10 text-sm">
          Right click here
        </button>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-56">
        <ContextMenuLabel>Actions</ContextMenuLabel>
        <ContextMenuGroup>
          <ContextMenuItem>
            Rename
            <ContextMenuShortcut>⌘R</ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem inset>Inset item</ContextMenuItem>
          <ContextMenuItem variant="destructive">Delete</ContextMenuItem>
          <ContextMenuItem disabled>Disabled</ContextMenuItem>
        </ContextMenuGroup>
        <ContextMenuSeparator />
        <ContextMenuCheckboxItem checked>Show hidden</ContextMenuCheckboxItem>
        <ContextMenuCheckboxItem checked={false}>Plain checkbox</ContextMenuCheckboxItem>
        <ContextMenuSeparator />
        <ContextMenuRadioGroup value="a">
          <ContextMenuRadioItem value="a">Option A</ContextMenuRadioItem>
          <ContextMenuRadioItem value="b">Option B</ContextMenuRadioItem>
        </ContextMenuRadioGroup>
        {submenu && <ContextMenuSeparator />}
        {submenu && (
          <ContextMenuSub>
            <ContextMenuSubTrigger>More</ContextMenuSubTrigger>
            <ContextMenuSubContent>
              <ContextMenuItem>Sub item one</ContextMenuItem>
            </ContextMenuSubContent>
          </ContextMenuSub>
        )}
      </ContextMenuContent>
    </ContextMenu>
  </div>
)

const port = (submenu: boolean, popupFirst: boolean) => (
  <Island component={ContextMenuPairDemo} props={{ submenu, popupFirst }} />
)

export const ReactClosed: Story = { render: () => content(true) }
export const PortClosed: Story = { render: () => port(true, true) }

// No submenu here, so the gate's first `-trigger` in the port is the button even with the popup drawn first.
export const ReactOpen: Story = { render: () => content(false), play: rightClick }
export const PortOpen: Story = { render: () => port(false, true), play: rightClick }

// With a submenu drawn, the popup goes after the trigger so the gate's first `-trigger` is the button (the Tab step starts from the popup's blocker, so its focus result differs from React's).
export const ReactSubmenuOpen: Story = { render: () => content(true), play: openSubmenu }
export const PortSubmenuOpen: Story = { render: () => port(true, false), play: openSubmenu }
