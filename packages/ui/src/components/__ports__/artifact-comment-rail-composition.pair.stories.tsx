import type { Meta, StoryObj } from '@storybook/react'

import '../../artifact-viewer-v2/artifact-viewer-v2.css'
import { ArtifactCommentRailComposition } from '../../artifact-viewer-v2/comments/ArtifactCommentRailComposition'
import { Island } from '../../effect-ui/Island'
import {
  canDeleteComment,
  editComment,
  RAIL_PAIR_USER,
  RailCompositionPairDemo,
  type RailPairVariant,
  railFrame,
  scenarioOf,
  submitReply,
} from './artifact-comment-rail-composition.pair.ui'

const meta = { title: 'Ports/ArtifactCommentRailComposition', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const ReactRail = ({ variant }: { variant: RailPairVariant }) => {
  const scenario = scenarioOf(variant)
  const live = scenario.interactive
  return (
    <div style={railFrame}>
      <ArtifactCommentRailComposition
        threads={scenario.threads}
        resolvedThreads={scenario.resolvedThreads}
        visibility={scenario.visibility}
        onVisibilityChange={noop}
        replyComposerRootId={scenario.replyComposerRootId}
        openReplyComposer={noop}
        closeReplyComposer={noop}
        submitReply={live ? submitReply : undefined}
        currentUserId={RAIL_PAIR_USER}
        currentUserDisplayName="Dana Reviewer"
        editComment={live ? editComment : undefined}
        canDeleteComment={live ? canDeleteComment : undefined}
        onRequestDelete={live ? noop : undefined}
        onInspectGuestIdentity={live ? noop : undefined}
        activateThread={live ? noop : undefined}
        hoverThread={live ? noop : undefined}
        resolveThread={live ? noop : undefined}
        reopenThread={live ? noop : undefined}
        copyThreadLink={live ? noop : undefined}
        renderDeliveryControl={
          live
            ? (thread) => (
                <button type="button" className="artifact-viewer-v2-comment-thread-action">
                  {`Send ${thread.root.id}`}
                </button>
              )
            : undefined
        }
        footer={<p className="artifact-viewer-v2-review-rail-empty">Footer</p>}
      />
    </div>
  )
}

const PortRail = ({ variant }: { variant: RailPairVariant }) => (
  <Island component={RailCompositionPairDemo} props={{ variant }} islandKey={`rail-${variant}`} />
)

export const ReactOpen: Story = { render: () => <ReactRail variant="open" /> }
export const PortOpen: Story = { render: () => <PortRail variant="open" /> }
export const ReactAll: Story = { render: () => <ReactRail variant="all" /> }
export const PortAll: Story = { render: () => <PortRail variant="all" /> }
export const ReactResolvedOnly: Story = { render: () => <ReactRail variant="resolved" /> }
export const PortResolvedOnly: Story = { render: () => <PortRail variant="resolved" /> }
export const ReactEmpty: Story = { render: () => <ReactRail variant="empty" /> }
export const PortEmpty: Story = { render: () => <PortRail variant="empty" /> }
export const ReactComposer: Story = { render: () => <ReactRail variant="composer" /> }
export const PortComposer: Story = { render: () => <PortRail variant="composer" /> }
export const ReactReadonly: Story = { render: () => <ReactRail variant="readonly" /> }
export const PortReadonly: Story = { render: () => <PortRail variant="readonly" /> }
