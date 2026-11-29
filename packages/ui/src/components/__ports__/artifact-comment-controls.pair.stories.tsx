import type { Meta, StoryObj } from '@storybook/react'

import '../../artifact-viewer-v2/artifact-viewer-v2.css'
import { ArtifactCommentActionsMenu } from '../../artifact-viewer-v2/comments/ArtifactCommentActionsMenu'
import { ArtifactSelectionToolbar } from '../../artifact-viewer-v2/comments/ArtifactSelectionToolbar'
import { Island } from '../../effect-ui/Island'
import { ArtifactCommentControlsDemo, TOOLBAR_RECT } from './artifact-comment-controls.pair.ui'

const meta = { title: 'Ports/ArtifactCommentControls', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

function ReactMenu({ edit, del }: { edit: boolean; del: boolean }) {
  return (
    <div className="flex h-48 w-[300px] justify-end p-4">
      <div className="artifact-viewer-v2-comment-actions-slot">
        <ArtifactCommentActionsMenu onEdit={edit ? () => {} : undefined} onDelete={del ? () => {} : undefined} />
      </div>
    </div>
  )
}

export const ReactMenuBoth: Story = { render: () => <ReactMenu edit del /> }
export const PortMenuBoth: Story = {
  render: () => <Island component={ArtifactCommentControlsDemo} props={{ variant: 'menu-both' }} />,
}
export const ReactMenuEdit: Story = { render: () => <ReactMenu edit del={false} /> }
export const PortMenuEdit: Story = {
  render: () => <Island component={ArtifactCommentControlsDemo} props={{ variant: 'menu-edit' }} />,
}
export const ReactMenuDelete: Story = { render: () => <ReactMenu edit={false} del /> }
export const PortMenuDelete: Story = {
  render: () => <Island component={ArtifactCommentControlsDemo} props={{ variant: 'menu-delete' }} />,
}

export const ReactToolbar: Story = {
  render: () => (
    <div className="h-48 w-[500px]">
      <ArtifactSelectionToolbar
        selectionToolbar={{ rect: new DOMRect(TOOLBAR_RECT.left, TOOLBAR_RECT.top, TOOLBAR_RECT.width, 20) }}
        commentSelection={() => {}}
        dismissSelection={() => {}}
        submitVerdict={() => {}}
      />
    </div>
  ),
}
export const PortToolbar: Story = {
  render: () => <Island component={ArtifactCommentControlsDemo} props={{ variant: 'toolbar' }} />,
}
