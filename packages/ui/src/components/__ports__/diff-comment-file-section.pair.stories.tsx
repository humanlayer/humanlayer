import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { DiffCommentFileSection } from '../diff-review/diff-comment-file-section'
import {
  DIFF_COMMENT_FILE_SECTION_PAIR_ACCEPT,
  DiffCommentFileSectionPair,
  type DiffCommentFileSectionPairVariant,
  diffCommentFileSectionPairLocation,
  diffCommentFileSectionPairThreads,
} from './diff-comment-file-section.pair.ui'

const meta = { title: 'Ports/DiffCommentFileSection', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const ReactSection = ({ variant }: { variant: DiffCommentFileSectionPairVariant }) => (
  <div className="w-[560px]">
    <DiffCommentFileSection
      {...diffCommentFileSectionPairLocation(variant)}
      threads={diffCommentFileSectionPairThreads(variant)}
      {...(variant === 'readonly'
        ? { currentUserId: 'user-me', onDelete: noop, onCopyLink: noop }
        : {
            taskId: 'task-1',
            currentUserId: 'user-me',
            onReply: DIFF_COMMENT_FILE_SECTION_PAIR_ACCEPT,
            onEdit: DIFF_COMMENT_FILE_SECTION_PAIR_ACCEPT,
            onDelete: noop,
            onCopyLink: noop,
            onResolve: noop,
            onDeliver: noop,
            onDeliveryModeChange: noop,
          })}
    />
  </div>
)

const PortSection = ({ variant }: { variant: DiffCommentFileSectionPairVariant }) => (
  <Island component={DiffCommentFileSectionPair} props={{ variant }} islandKey={`file-section-${variant}`} />
)

export const ReactEmpty: Story = { render: () => <ReactSection variant="empty" /> }
export const PortEmpty: Story = { render: () => <PortSection variant="empty" /> }
export const ReactFile: Story = { render: () => <ReactSection variant="file" /> }
export const PortFile: Story = { render: () => <PortSection variant="file" /> }
export const ReactMissing: Story = { render: () => <ReactSection variant="missing" /> }
export const PortMissing: Story = { render: () => <PortSection variant="missing" /> }
export const ReactReadonly: Story = { render: () => <ReactSection variant="readonly" /> }
export const PortReadonly: Story = { render: () => <PortSection variant="readonly" /> }
