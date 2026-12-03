import { Layer } from 'effect'

import { SlackHttpClientLive } from '../../src/effects/services/slack/slack-http-client.layer'
import { SlackProviderClient } from '../../src/effects/services/slack/slack.client'
import { SlackService } from '../../src/effects/services/slack/slack.service'

/**
 * The real Slack service over the real provider client and Slack transport, as production builds
 * it when Slack is set up. Config and the HttpClient come from the test.
 */
export const slackServiceLayer = SlackService.layer.pipe(
	Layer.provide(SlackProviderClient.layer),
	Layer.provide(SlackHttpClientLive),
)
