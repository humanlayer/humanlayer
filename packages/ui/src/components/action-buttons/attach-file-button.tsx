import { Island } from '@humanlayer/ui/effect-ui/Island'

import { AttachFileButton as AttachFileButtonUi } from './attach-file-button.ui'

export interface AttachFileButtonProps {
  onFiles: (files: File[]) => void
  disabled?: boolean
}

export function AttachFileButton({ onFiles, disabled }: AttachFileButtonProps) {
  return <Island component={AttachFileButtonUi} props={{ disabled }} onEmit={(event) => onFiles([...event.files])} />
}
