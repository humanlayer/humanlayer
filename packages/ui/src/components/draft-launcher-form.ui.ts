import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Content, Editor } from '@tiptap/core'
import { Effect, Schema } from 'effect'
import { FolderOpen, LoaderCircle as Loader2, Send, TextSearch, X } from 'lucide'

import { CodingAgentEffectSchema } from '@humanlayer/schemas/coding-agent'
import type { AgentOption } from '../constants/agents'
import type { ModelPickerOption } from '../constants/models'
import { PERMISSION_MODES } from '../constants/permission-modes'
import type { ProviderOption } from '../constants/providers'
import { Icon } from '../effect-ui/icon'
import { opaque } from '../effect-ui/opaque'
import { readDroppedFiles } from '../lib/dropped-files'
import { cn } from '../lib/utils'
import { AttachFileButton } from './action-buttons/attach-file-button.ui'
import { Button } from './button.ui'
import { Checkbox } from './checkbox.ui'
import { DirectorySearchInput } from './directory-search-input.ui'
import { DraftActionButtons } from './draft-action-buttons.ui'
import { Input } from './input.ui'
import { Label } from './label.ui'
import { RichTextEditor, RichTextEditorProps } from './rich-text-editor.ui'
import type { SlashCommand } from './slash-command-list.ui'
import type { StatusBarAgentOption } from './status-bar.ui'
import { StatusBar, StatusBarProps } from './status-bar.ui'

type EffortCapability = { readonly supported: false } | { readonly supported: true; readonly levels: readonly string[] }

const Files = Schema.Array(Schema.instanceOf(File))

// The React `onX` callback props that only switch a feature on are flags here (`agentChangeable`, `effortChangeable`, `fastModeChangeable`, `acceptsFilePaste`, `fileDroppable`, `discardable`); the callbacks that carry a value are events.
// `directoryInput` and `workingDirectoryDescription` are the React `DirectoryInputComponent` and `workingDirectoryDescription` props, drawn as slots: set `customDirectoryInput` and `describesWorkingDirectory` when the parent fills them. Without `customDirectoryInput` the form draws the ported `DirectorySearchInput`.
// `editorCommand` replaces `editorRef`: give a new `id` for each focus request. The tiptap editor is reported by `CreatedEditor`.
export const DraftLauncherFormProps = Schema.Struct({
  title: Schema.String,
  workingDir: Schema.String,
  workingDirectoryLabel: Schema.optional(Schema.String),
  describesWorkingDirectory: Schema.optional(Schema.Boolean),
  customDirectoryInput: Schema.optional(Schema.Boolean),
  /** Drops the working directory field, e.g. while the launch has no folder to show yet. */
  hideWorkingDirectory: Schema.optional(Schema.Boolean),
  content: opaque<Content | null>(),
  recentDirectories: Schema.optional(Schema.Array(Schema.String)),
  model: Schema.String,
  /** Picker rows from the selected host's runtime catalog; falls back to the bundled list. */
  modelOptions: Schema.optional(opaque<ReadonlyArray<ModelPickerOption>>()),
  agent: Schema.optional(opaque<AgentOption>()),
  provider: Schema.optional(opaque<ProviderOption>()),
  agentOptions: Schema.optional(opaque<readonly StatusBarAgentOption[]>()),
  agentChangeable: Schema.optional(Schema.Boolean),
  bypassEnabled: Schema.Boolean,
  permissionsMode: Schema.Literals(PERMISSION_MODES),
  codingAgent: Schema.optional(CodingAgentEffectSchema),
  bypassTimeoutMinutes: Schema.NullOr(Schema.Number),
  status: Schema.optional(StatusBarProps.fields.status),
  statusText: Schema.optional(Schema.String),
  discardable: Schema.optional(Schema.Boolean),
  isSubmitting: Schema.optional(Schema.Boolean),
  submitDisabled: Schema.optional(Schema.Boolean),
  /** Key gesture that submits from the editor. */
  submitShortcut: Schema.optional(Schema.Literals(['enter', 'mod+enter'])),
  /** Platform-aware label for the active submit shortcut. */
  submitShortcutLabel: Schema.optional(Schema.String),
  pendingUploadCount: Schema.optional(Schema.Number),
  placeholder: Schema.optional(Schema.String),
  slashCommands: Schema.optional(opaque<SlashCommand[]>()),
  /** Show hint in slash command list that other skills may be available */
  showSkillsHint: Schema.optional(Schema.Boolean),
  /** Suggestion config for @-mention file/artifact autocomplete */
  fileMentionSuggestion: RichTextEditorProps.fields.fileMentionSuggestion,
  editorCommand: RichTextEditorProps.fields.command,
  acceptsFilePaste: Schema.optional(Schema.Boolean),
  fileDroppable: Schema.optional(Schema.Boolean),
  class: Schema.optional(Schema.String),
  /** Controlled open state for the model selector dropdown */
  modelSelectorOpen: Schema.optional(Schema.Boolean),
  effort: Schema.optional(Schema.NullOr(Schema.String)),
  effortCapability: Schema.optional(opaque<EffortCapability>()),
  effortChangeable: Schema.optional(Schema.Boolean),
  /** Controlled open state for the effort selector dropdown */
  effortSelectorOpen: Schema.optional(Schema.Boolean),
  fastMode: Schema.optional(Schema.Boolean),
  fastModeCapability: Schema.optional(Schema.Struct({ supported: Schema.Boolean })),
  fastModeChangeable: Schema.optional(Schema.Boolean),
  showUpdateTaskDirCheckbox: Schema.optional(Schema.Boolean),
  updateTaskDir: Schema.optional(Schema.Boolean),
  /** Label for the "update task dir" checkbox. Defaults to owner wording. */
  updateTaskDirCheckboxLabel: Schema.optional(Schema.String),
})

// A request carries the value the parent should store: the form holds none of them (they are controlled), only whether the editor has focus and whether a file drag is over the card.
export const DraftLauncherFormEvents = UiSchema.TaggedEnum({
  RequestedTitle: { title: Schema.String },
  RequestedWorkingDir: { dir: Schema.String },
  RequestedContent: { content: opaque<Content>() },
  // The React `onModelChange`.
  PickedModel: { model: Schema.String },
  // The React `onAgentProviderChange(option)`, or `onAgentChange(option.agent)` when only that was given.
  PickedAgentOption: { option: opaque<StatusBarAgentOption>() },
  RequestedOpenModelSelector: {},
  RequestedCloseModelSelector: {},
  PickedEffort: { effort: Schema.String },
  RequestedOpenEffortSelector: {},
  RequestedCloseEffortSelector: {},
  ToggledFastMode: { next: Schema.Boolean },
  ToggledBypass: {},
  PickedPermissionMode: { mode: Schema.Literals(['default', 'accept_edits', 'auto']) },
  RequestedSubmit: {},
  RequestedDiscard: {},
  PastedFiles: { files: Files },
  DroppedFiles: { files: Files },
  ToggledUpdateTaskDir: { checked: Schema.Boolean },
  // The tiptap editor, for the consumers that read the document (the React `editorRef.current.editor`).
  CreatedEditor: { editor: opaque<Editor>() },
})

const DraftLauncherFormMessage = UiSchema.TaggedEnum({
  UpdatedTitleInput: { title: Schema.String },
  RequestedDirectoryValue: { dir: Schema.String },
  ToggledUpdateTaskDirCheckbox: { checked: Schema.Boolean },
  ChangedEditorContent: { content: opaque<Content>() },
  FocusedEditor: {},
  BlurredEditor: {},
  PressedEditorSubmit: {},
  PastedEditorFiles: { files: Files },
  CreatedEditor: { editor: opaque<Editor>() },
  PickedStatusBarAgent: { option: opaque<StatusBarAgentOption>() },
  PickedStatusBarModel: { model: Schema.String },
  RequestedOpenStatusBarModelSelector: {},
  RequestedCloseStatusBarModelSelector: {},
  PickedStatusBarEffort: { effort: Schema.String },
  RequestedOpenStatusBarEffortSelector: {},
  RequestedCloseStatusBarEffortSelector: {},
  ToggledStatusBarFastMode: { next: Schema.Boolean },
  ToggledDraftBypass: {},
  PickedDraftPermissionMode: { mode: Schema.Literals(['default', 'accept_edits', 'auto']) },
  PickedAttachedFiles: { files: Files },
  ClickedDiscard: {},
  ClickedLaunch: {},
  EnteredCardDrag: {},
  LeftCardDrag: {},
  DroppedOnCard: { files: Files, uriList: Schema.String },
  CompletedReadDroppedFiles: { files: Files },
})

// A drop with no file in `files` may carry local paths in `text/uri-list` (WebKitGTK): the registered path reader turns them into files.
const ReadDroppedFiles = Command.make('ui/ReadDroppedFiles', { args: { uriList: Schema.String } }, ({ uriList }) =>
  Effect.tryPromise(() => {
    const transfer = new DataTransfer()
    transfer.setData('text/uri-list', uriList)
    return readDroppedFiles(transfer)
  }).pipe(
    Effect.match({
      onSuccess: (files) => DraftLauncherFormMessage.CompletedReadDroppedFiles({ files }),
      onFailure: () => DraftLauncherFormMessage.CompletedReadDroppedFiles({ files: [] }),
    }),
  ),
)

const DRAG_TYPES = ['Files', 'text/uri-list']

// Draw it as `DraftLauncherForm(h, { props: { title, workingDir, content, model, ... }, onEmit: { RequestedTitle: ({ title }) => msg, ... }, slots: { directoryInput?, workingDirectoryDescription? } })`.
// Not reproduced: the drag handlers' `stopPropagation()` (the kit cannot stop it), the drag counter (the kit sends `dragenter` and `dragleave` to the card itself, not its children), and the working directory `onBlur` of the default directory input (React's `DirectorySearchInput` ignored it too).
export const DraftLauncherForm = Html.component({
  name: 'DraftLauncherForm',
  props: DraftLauncherFormProps,
  model: Schema.Struct({ isFocused: Schema.Boolean, isDragging: Schema.Boolean }),
  message: DraftLauncherFormMessage,
  events: DraftLauncherFormEvents,
  slots: ['directoryInput', 'workingDirectoryDescription'],
}).make({
  init: () => ({ isFocused: false, isDragging: false }),
  update: {
    UpdatedTitleInput: ($, { title }) => $.emit(DraftLauncherFormEvents.RequestedTitle({ title })),
    RequestedDirectoryValue: ($, { dir }) => $.emit(DraftLauncherFormEvents.RequestedWorkingDir({ dir })),
    ToggledUpdateTaskDirCheckbox: ($, { checked }) =>
      $.emit(DraftLauncherFormEvents.ToggledUpdateTaskDir({ checked })),
    ChangedEditorContent: ($, { content }) => $.emit(DraftLauncherFormEvents.RequestedContent({ content })),
    FocusedEditor: ($) => $.evolve({ isFocused: true }),
    BlurredEditor: ($) => $.evolve({ isFocused: false }),
    PressedEditorSubmit: ($) => $.emit(DraftLauncherFormEvents.RequestedSubmit()),
    PastedEditorFiles: ($, { files }) => $.emit(DraftLauncherFormEvents.PastedFiles({ files })),
    CreatedEditor: ($, { editor }) => $.emit(DraftLauncherFormEvents.CreatedEditor({ editor })),
    PickedStatusBarAgent: ($, { option }) => $.emit(DraftLauncherFormEvents.PickedAgentOption({ option })),
    PickedStatusBarModel: ($, { model }) => $.emit(DraftLauncherFormEvents.PickedModel({ model })),
    RequestedOpenStatusBarModelSelector: ($) => $.emit(DraftLauncherFormEvents.RequestedOpenModelSelector()),
    RequestedCloseStatusBarModelSelector: ($) => $.emit(DraftLauncherFormEvents.RequestedCloseModelSelector()),
    PickedStatusBarEffort: ($, { effort }) => $.emit(DraftLauncherFormEvents.PickedEffort({ effort })),
    RequestedOpenStatusBarEffortSelector: ($) => $.emit(DraftLauncherFormEvents.RequestedOpenEffortSelector()),
    RequestedCloseStatusBarEffortSelector: ($) => $.emit(DraftLauncherFormEvents.RequestedCloseEffortSelector()),
    ToggledStatusBarFastMode: ($, { next }) => $.emit(DraftLauncherFormEvents.ToggledFastMode({ next })),
    ToggledDraftBypass: ($) => $.emit(DraftLauncherFormEvents.ToggledBypass()),
    PickedDraftPermissionMode: ($, { mode }) => $.emit(DraftLauncherFormEvents.PickedPermissionMode({ mode })),
    PickedAttachedFiles: ($, { files }) => $.emit(DraftLauncherFormEvents.DroppedFiles({ files })),
    ClickedDiscard: ($) => $.emit(DraftLauncherFormEvents.RequestedDiscard()),
    ClickedLaunch: ($) => $.emit(DraftLauncherFormEvents.RequestedSubmit()),
    // The card shows the drop only when the parent takes files.
    EnteredCardDrag: ($) => ($.props.fileDroppable === true ? $.evolve({ isDragging: true }) : $.model),
    LeftCardDrag: ($) => $.evolve({ isDragging: false }),
    DroppedOnCard: ($, { files, uriList }) => {
      const cleared = $.evolve({ isDragging: false })
      if ($.props.fileDroppable !== true) {
        return cleared
      }
      if (files.length > 0) {
        return cleared.emit(DraftLauncherFormEvents.DroppedFiles({ files }))
      }
      return uriList === '' ? cleared : cleared.run(ReadDroppedFiles.make({ uriList }))
    },
    CompletedReadDroppedFiles: ($, { files }) =>
      files.length > 0 ? $.emit(DraftLauncherFormEvents.DroppedFiles({ files })) : $.model,
  },
  view: (h, model) => {
    const {
      title,
      workingDir,
      workingDirectoryLabel = 'working directory',
      describesWorkingDirectory = false,
      customDirectoryInput = false,
      hideWorkingDirectory = false,
      content,
      recentDirectories = [],
      model: selectedModel,
      modelOptions,
      agent,
      provider,
      agentOptions,
      agentChangeable = false,
      bypassEnabled,
      permissionsMode,
      codingAgent,
      bypassTimeoutMinutes,
      status = 'draft',
      statusText,
      discardable = false,
      isSubmitting = false,
      submitDisabled = false,
      submitShortcut = 'mod+enter',
      submitShortcutLabel,
      pendingUploadCount = 0,
      placeholder = 'What would you like to build?',
      slashCommands = [],
      showSkillsHint = false,
      fileMentionSuggestion,
      editorCommand,
      acceptsFilePaste = false,
      fileDroppable = false,
      class: className,
      modelSelectorOpen,
      effort,
      effortCapability,
      effortChangeable = false,
      effortSelectorOpen,
      fastMode,
      fastModeCapability,
      fastModeChangeable = false,
      showUpdateTaskDirCheckbox = false,
      updateTaskDir = false,
      updateTaskDirCheckboxLabel = "Update task's default working directory",
    } = h.props
    const resolvedSubmitShortcutLabel = submitShortcutLabel ?? (submitShortcut === 'enter' ? 'Enter' : '⌘+Enter')
    const { isFocused, isDragging } = model

    return h.div.class(cn('@container flex flex-col', className)).children(
      // Title Input
      h.div
        .class('px-2 mb-2')
        .children(
          Label(h, { class: 'text-xs uppercase tracking-wider text-muted-foreground' }).children(
            Icon(h, 'TextSearch', TextSearch, { class: 'h-3 w-3 inline-block mr-1' }),
            ' title',
          ),
          Input(h, { class: 'mt-1' })
            .attr('placeholder', 'Describe this session...')
            .value(title)
            .disabled(isSubmitting)
            .on('input', ({ value }) => DraftLauncherFormMessage.UpdatedTitleInput({ title: value })),
        ),
      // Working Directory
      !hideWorkingDirectory &&
        h.div.class('px-2 mb-2').children(
          Label(h, { class: 'text-xs uppercase tracking-wider text-muted-foreground' }).children(
            Icon(h, 'FolderOpen', FolderOpen, { class: 'h-3 w-3 inline-block mr-1' }),
            ` ${workingDirectoryLabel}`,
          ),
          customDirectoryInput
            ? h.slots.directoryInput
            : DirectorySearchInput(h, {
                props: {
                  value: workingDir,
                  placeholder: 'Select a directory to work in...',
                  recentDirectories,
                  disabled: isSubmitting,
                  class: 'mt-1',
                  anchorId: h.id('working-directory'),
                },
                onEmit: { RequestedValue: ({ value }) => DraftLauncherFormMessage.RequestedDirectoryValue({ dir: value }) },
              }),
          describesWorkingDirectory
            ? h.p.class('mt-1 text-xs text-muted-foreground').children(h.slots.workingDirectoryDescription)
            : null,
        ),
      // Update Task Default Working Directory Checkbox
      showUpdateTaskDirCheckbox &&
        h.div.class('flex items-center space-x-2 px-2 mb-2').children(
          Checkbox(h, {
            key: 'update-task-dir',
            id: 'update-task-dir',
            checked: updateTaskDir,
            onCheckedChange: (checked) => DraftLauncherFormMessage.ToggledUpdateTaskDirCheckbox({ checked }),
          }),
          Label(h, { class: 'text-sm text-muted-foreground cursor-pointer' })
            .attrs({ for: 'update-task-dir' })
            .children(updateTaskDirCheckboxLabel),
        ),
      // Draft Input Card - Compact like WUI
      h.div.class('px-2').children(
        h.div
          .class(cn('border rounded-lg py-2 px-2 relative', isDragging && 'border-dashed border-[var(--terminal-accent)]'))
          .dropTarget({ accepts: DRAG_TYPES })
          .on('dragenter', DraftLauncherFormMessage.EnteredCardDrag())
          .on('dragleave', DraftLauncherFormMessage.LeftCardDrag())
          .on('drop', ({ files, data }) =>
            DraftLauncherFormMessage.DroppedOnCard({ files, uriList: data['text/uri-list'] ?? '' }),
          )
          .children(
            isDragging
              ? h.div
                  .class(
                    'absolute inset-0 z-10 flex items-center justify-center rounded-lg bg-[color-mix(in_srgb,var(--terminal-accent)_10%,transparent)] pointer-events-none',
                  )
                  .children(
                    h.span
                      .class('text-[var(--terminal-accent)] font-mono text-sm uppercase tracking-wider')
                      .children('Drop files here'),
                  )
              : null,
            h.div
              .class(
                cn(
                  'border-l-2 pl-2 pr-2 space-y-2 transition-colors',
                  isFocused ? 'border-[var(--terminal-accent)]' : 'border-transparent',
                ),
              )
              .children(
                // Status Bar
                StatusBar(h, {
                  props: {
                    status,
                    statusText,
                    agent,
                    provider,
                    agentOptions,
                    agentChangeable,
                    model: selectedModel,
                    modelOptions,
                    disabled: isSubmitting,
                    modelSelectorOpen,
                    effort,
                    effortCapability,
                    effortChangeable,
                    effortSelectorOpen,
                    fastMode,
                    fastModeCapability,
                    fastModeChangeable,
                  },
                  onEmit: {
                    PickedAgent: ({ option }) => DraftLauncherFormMessage.PickedStatusBarAgent({ option }),
                    PickedModel: ({ model: picked }) => DraftLauncherFormMessage.PickedStatusBarModel({ model: picked }),
                    RequestedOpenModelSelector: () => DraftLauncherFormMessage.RequestedOpenStatusBarModelSelector(),
                    RequestedCloseModelSelector: () => DraftLauncherFormMessage.RequestedCloseStatusBarModelSelector(),
                    PickedEffort: ({ effort: picked }) => DraftLauncherFormMessage.PickedStatusBarEffort({ effort: picked }),
                    RequestedOpenEffortSelector: () => DraftLauncherFormMessage.RequestedOpenStatusBarEffortSelector(),
                    RequestedCloseEffortSelector: () => DraftLauncherFormMessage.RequestedCloseStatusBarEffortSelector(),
                    ToggledFastMode: ({ next }) => DraftLauncherFormMessage.ToggledStatusBarFastMode({ next }),
                  },
                }),
                // Rich Text Editor
                RichTextEditor(h, {
                  props: {
                    value: content,
                    placeholder: isFocused ? placeholder : 'ENTER to start typing...',
                    disabled: isSubmitting,
                    slashCommands,
                    showSkillsHint,
                    fileMentionSuggestion,
                    submittable: true,
                    submitShortcut,
                    acceptsFilePaste,
                    command: editorCommand,
                  },
                  onEmit: {
                    Changed: ({ value }) => DraftLauncherFormMessage.ChangedEditorContent({ content: value }),
                    RequestedSubmit: () => DraftLauncherFormMessage.PressedEditorSubmit(),
                    Focused: () => DraftLauncherFormMessage.FocusedEditor(),
                    Blurred: () => DraftLauncherFormMessage.BlurredEditor(),
                    PastedFiles: ({ files }) => DraftLauncherFormMessage.PastedEditorFiles({ files }),
                    Created: ({ editor }) => DraftLauncherFormMessage.CreatedEditor({ editor }),
                  },
                }),
                // Action buttons row
                h.div.class('flex items-center justify-between gap-2').children(
                  h.div.class('flex items-center gap-1').children(
                    DraftActionButtons(h, {
                      bypassEnabled,
                      bypassTimeoutConfiguredMinutes: bypassTimeoutMinutes,
                      onToggleBypass: DraftLauncherFormMessage.ToggledDraftBypass(),
                      permissionsMode,
                      onPermissionModeChange: (mode) => DraftLauncherFormMessage.PickedDraftPermissionMode({ mode }),
                      codingAgent,
                    }),
                    AttachFileButton(h, {
                      props: { disabled: !fileDroppable },
                      onEmit: { Picked: ({ files }) => DraftLauncherFormMessage.PickedAttachedFiles({ files }) },
                    }),
                  ),
                  h.div.class('flex items-center gap-2').children(
                    pendingUploadCount > 0
                      ? h.div
                          .class('flex items-center gap-1.5 text-xs text-muted-foreground')
                          .children(
                            Icon(h, 'LoaderCircle', Loader2, { class: 'h-3 w-3 animate-spin' }),
                            `Uploading ${pendingUploadCount} ${pendingUploadCount === 1 ? 'file' : 'files'}...`,
                          )
                      : null,
                    discardable
                      ? Button(h, { variant: 'secondary', class: 'h-7 px-2 text-xs' })
                          .attrs({ 'aria-label': 'Discard draft', title: 'Discard draft (E)' })
                          .on('click', DraftLauncherFormMessage.ClickedDiscard())
                          .disabled(isSubmitting)
                          .children(
                            Icon(h, 'X', X, { class: 'h-3.5 w-3.5 @[720px]:mr-1' }),
                            h.span
                              .class('hidden @[720px]:inline')
                              .children(
                                'Discard',
                                h.kbd.class('ml-1 px-1 py-0.5 text-xs bg-muted/50 rounded border border-border').children('E'),
                              ),
                          )
                      : null,
                    Button(h, { variant: 'default', class: 'h-7 px-2 text-xs' })
                      .attrs({
                        'aria-label': isSubmitting ? 'Launching draft' : 'Launch draft',
                        title: isSubmitting ? 'Launching draft' : `Launch draft (${resolvedSubmitShortcutLabel})`,
                      })
                      .on('click', DraftLauncherFormMessage.ClickedLaunch())
                      .disabled(submitDisabled || isSubmitting)
                      .children(
                        Icon(h, 'Send', Send, { class: 'h-3.5 w-3.5 @[720px]:mr-1' }),
                        h.span
                          .class('hidden @[720px]:inline')
                          .children(
                            isSubmitting ? 'Launching...' : 'Launch',
                            h.kbd.class('ml-1 px-1 py-0.5 text-xs bg-muted/50 rounded').children(resolvedSubmitShortcutLabel),
                          ),
                      ),
                  ),
                ),
              ),
          ),
      ),
    )
  },
})
