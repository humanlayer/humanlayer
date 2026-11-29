// The React implementations as they were before the port, kept as the baseline of the pair stories.
import { Button } from '@humanlayer/ui/components/button'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip'
import { cn } from '@humanlayer/ui/lib/utils'
import { FolderOpen, ShieldOff, SkipForward, Split } from 'lucide-react'
import { useRef } from 'react'

interface LegacyAutoAdvanceButtonProps {
  enabled: boolean
  onToggle: () => void
  nextStepName: string
}

export function LegacyAutoAdvanceButton({ enabled, onToggle, nextStepName }: LegacyAutoAdvanceButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          className={cn(
            'h-7 px-2',
            enabled && [
              'bg-[var(--terminal-success)]/15',
              'text-[var(--terminal-success)]',
              'border-[var(--terminal-success)]/30',
              'hover:bg-[var(--terminal-success)]/25',
              'hover:border-[var(--terminal-success)]',
            ],
          )}
          onClick={onToggle}
        >
          <SkipForward className="h-3.5 w-3.5" fill="currentColor" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        <p className="flex items-center gap-1">
          Advance to {nextStepName} when finished{' '}
          <KeyboardShortcut>⌥+⇧+A</KeyboardShortcut>
        </p>
      </TooltipContent>
    </Tooltip>
  )
}


interface LegacyBypassButtonProps {
  enabled: boolean
  onToggle: () => void
  disabled?: boolean
  disabledTooltip?: string
}

export function LegacyBypassButton({ enabled, onToggle, disabled, disabledTooltip }: LegacyBypassButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          disabled={disabled}
          aria-label="Bypass permissions"
          aria-pressed={enabled}
          className={cn(
            'h-7 px-2',
            disabled && 'pointer-events-none',
            enabled && [
              'bg-[var(--terminal-error)]/15',
              'text-[var(--terminal-error)]',
              'border-[var(--terminal-error)]/40',
              'hover:bg-[var(--terminal-error)]/25',
              'hover:border-[var(--terminal-error)]',
            ],
          )}
          onClick={onToggle}
        >
          <ShieldOff className="h-3.5 w-3.5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        <p className="flex items-center gap-1">
          {disabled ? (
            (disabledTooltip ?? 'Bypass permissions unavailable')
          ) : (
            <>
              {enabled ? 'Disable' : 'Enable'} bypass permissions <KeyboardShortcut>⌥+Y</KeyboardShortcut>
            </>
          )}
        </p>
      </TooltipContent>
    </Tooltip>
  )
}


interface LegacyForkButtonProps {
  onFork: () => void
  disabled?: boolean
}

export function LegacyForkButton({ onFork, disabled }: LegacyForkButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 px-2"
          onClick={onFork}
          disabled={disabled}
        >
          <Split className="h-3.5 w-3.5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        <p className="flex items-center gap-1">
          Fork session <KeyboardShortcut>⌘+Y</KeyboardShortcut>
        </p>
      </TooltipContent>
    </Tooltip>
  )
}


interface LegacyAttachFileButtonProps {
  onFiles: (files: File[]) => void
  disabled?: boolean
}

export function LegacyAttachFileButton({ onFiles, disabled }: LegacyAttachFileButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null)

  const handleClick = () => {
    inputRef.current?.click()
  }

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    if (files.length > 0) {
      onFiles(files)
    }
    // Reset so the same file can be re-selected
    e.target.value = ''
  }

  return (
    <>
      <input ref={inputRef} type="file" multiple className="hidden" onChange={handleChange} />
      <Tooltip>
        <TooltipTrigger asChild>
          <Button size="sm" variant="ghost" className="h-7 px-2" onClick={handleClick} disabled={disabled}>
            <FolderOpen className="h-3.5 w-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          <p>Attach files</p>
        </TooltipContent>
      </Tooltip>
    </>
  )
}
