import type { Meta, StoryObj } from '@storybook/react'
import { IterationCcw, AlertTriangle } from 'lucide-react'
import { useState } from 'react'

import { Island } from '../../effect-ui/Island'
import { Button } from '../button'
import { Checkbox } from '../checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../dialog'
import { IterateConfirmDialog } from '../iterate-confirm-dialog.ui'
import { KeyboardShortcut } from '../keyboard-shortcut'
import { Label } from '../label'
import { MultiplayerPromptingEnableDialog } from '../multiplayer-prompting-enable-dialog.ui'
import { SaveDraftDialog } from '../save-draft-dialog.ui'

const meta = { title: 'Ports/ConfirmDialogs', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const shortcut = () =>
  typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('mac') ? '⌘' : 'Ctrl'

// The markup the React dialogs rendered before they became Island adapters, with the hotkeys left out.
const ReactIterateDialog = () => {
  const [localDontShow, setLocalDontShow] = useState(false)
  return (
  <Dialog open onOpenChange={() => {}}>
    <DialogContent
      className="overflow-hidden"
      style={{ width: 'min(90%, 35rem)', maxWidth: 'min(90%, 35rem)' }}
      onEscapeKeyDown={(e) => e.preventDefault()}
      onPointerDownOutside={(e) => e.preventDefault()}
    >
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 text-[var(--terminal-success)] text-base font-bold">
          <IterationCcw className="h-4 w-4" />
          Continue in New Session?
        </DialogTitle>
        <DialogDescription asChild>
          <div className="space-y-2">
            <p>
              This will launch an iteration on the current workflow phase in a new session. Make sure any feedback is
              captured in your message or the current artifacts before proceeding.
            </p>
          </div>
        </DialogDescription>
      </DialogHeader>
      <div className="flex items-center space-x-2 py-2">
        <Checkbox
          id="dont-show-again"
          checked={localDontShow}
          onCheckedChange={(checked) => setLocalDontShow(checked === true)}
        />
        <Label htmlFor="dont-show-again" className="text-sm text-muted-foreground cursor-pointer">
          Don't show me this again
        </Label>
      </div>
      <DialogFooter>
        <Button variant="outline">Cancel</Button>
        <Button variant="loud-success-cta">
          Continue in New Session
          <kbd className="ml-1 px-1 py-0.5 text-xs bg-muted/50 rounded">{shortcut()}+ENTER</kbd>
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
  )
}

const ReactSaveDraftDialog = () => (
  <Dialog open onOpenChange={() => {}}>
    <DialogContent
      className="overflow-hidden"
      onEscapeKeyDown={(e) => e.preventDefault()}
      onPointerDownOutside={(e) => e.preventDefault()}
    >
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 text-base font-bold">Unsaved Changes</DialogTitle>
        <DialogDescription>
          You have unsaved changes in your draft. Would you like to save them before leaving?
        </DialogDescription>
      </DialogHeader>
      <DialogFooter className="flex-col sm:flex-row gap-2">
        <Button variant="outline">
          Discard
          <kbd className="ml-1 px-1 py-0.5 text-xs bg-muted/50 rounded">X</kbd>
        </Button>
        <Button>
          Save Draft
          <kbd className="ml-1 px-1 py-0.5 text-xs bg-muted/50 rounded">{shortcut()}+ENTER</kbd>
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
)

const ReactMultiplayerDialog = ({ isPending }: { isPending: boolean }) => {
  const [acknowledged, setAcknowledged] = useState(false)
  return (
  <Dialog
    open
    onOpenChange={(nextOpen) => {
      if (!nextOpen) setAcknowledged(false)
    }}
  >
    <DialogContent className="sm:max-w-xl" onPointerDownOutside={(event) => event.preventDefault()}>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <AlertTriangle className="size-5 text-amber-500" />
          Enable Multiplayer Prompting
        </DialogTitle>
        <DialogDescription>
          Multiplayer Prompting lets trusted collaborators send prompts to coding agents running on session
          owners&apos; machines.
        </DialogDescription>
      </DialogHeader>

      <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-4 text-sm">
        Only enable this for an organization whose members you trust. Session owners should actively monitor shared
        sessions while collaborators have prompt access.
      </div>

      <Label className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 font-normal">
        <Checkbox
          checked={acknowledged}
          onCheckedChange={(checked) => setAcknowledged(checked === true)}
          aria-label="Acknowledge Multiplayer Prompting machine access warning"
        />
        <span>I understand collaborators will be able to run prompts on a session owner&apos;s machine.</span>
      </Label>

      <DialogFooter>
        <Button variant="outline" disabled={isPending}>
          Cancel
        </Button>
        <Button disabled={!acknowledged || isPending}>
          {isPending ? 'Enabling...' : 'Enable Multiplayer Prompting'}
          <KeyboardShortcut size="xs">⌘+ENTER</KeyboardShortcut>
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
  )
}

export const ReactIterate: Story = { render: () => <ReactIterateDialog /> }
export const PortIterate: Story = {
  render: () => <Island component={IterateConfirmDialog} props={{ open: true, silenced: false }} />,
}

export const ReactSaveDraft: Story = { render: () => <ReactSaveDraftDialog /> }
export const PortSaveDraft: Story = {
  render: () => <Island component={SaveDraftDialog} props={{ open: true }} />,
}

export const ReactMultiplayer: Story = { render: () => <ReactMultiplayerDialog isPending={false} /> }
export const PortMultiplayer: Story = {
  render: () => <Island component={MultiplayerPromptingEnableDialog} props={{ open: true }} />,
}

export const ReactMultiplayerPending: Story = { render: () => <ReactMultiplayerDialog isPending /> }
export const PortMultiplayerPending: Story = {
  render: () => <Island component={MultiplayerPromptingEnableDialog} props={{ open: true, isPending: true }} />,
}
