import { Island } from '@humanlayer/ui/effect-ui/Island'

import { QueueSplitButton as QueueSplitButtonUi } from './queue-split-button.ui'

export interface QueueSplitButtonProps {
  onQueue: () => void
  onInterrupt: () => void
  onInterruptAndSend: () => void
  disabled?: boolean
  queueShortcut?: string
  interruptShortcut?: string
  interruptAndSendShortcut?: string
  className?: string
}

export function QueueSplitButton({
  onQueue,
  onInterrupt,
  onInterruptAndSend,
  disabled,
  queueShortcut,
  interruptShortcut,
  interruptAndSendShortcut,
  className,
}: QueueSplitButtonProps) {
  return (
    <Island
      component={QueueSplitButtonUi}
      props={{ disabled, queueShortcut, interruptShortcut, interruptAndSendShortcut, class: className }}
      onEmit={(event) => {
        switch (event._tag) {
          case 'RequestedQueue':
            onQueue()
            return
          case 'RequestedInterrupt':
            onInterrupt()
            return
          case 'RequestedInterruptAndSend':
            onInterruptAndSend()
            return
        }
      }}
    />
  )
}
