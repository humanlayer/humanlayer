# Fake WorkOS (local dev only)

Runs the local dev stack with no WorkOS credentials. You are signed in as one fixed user in one fixed
organization, and the daemon registers as a host for that user.

It signs an access token for anyone who asks. It binds `127.0.0.1` and must never be exposed.

## Start and stop

Prerequisite: `bun --bun run devstack sync --compose` has run in this worktree (containers up, `.env` generated).

```bash
bun apps/devstack/src/fake-workos/mock-stack.ts up     # everything, in tmux session riptide-<stack id>
bun apps/devstack/src/fake-workos/mock-stack.ts down   # stop the tmux session (containers keep running)
bun apps/devstack/src/fake-workos/mock-stack.ts env    # only rewrite the marked block in .env
bun apps/devstack/src/fake-workos/server.ts            # only the fake, on port 9455
```

`up` does this, in order:

1. Writes the `# <fake-workos-mock-stack>` block at the end of the worktree `.env` (replacing an older one).
2. Kills and recreates the tmux session, with three windows: `fake-workos`, `api`, `stack` (sync proxy, UI dev
   server, daemon, Electron).
3. Runs `devstack set-local-org` with the fixed ids, then `devstack sync --compose --seed`. This upserts the
   `organizations` and `organization_settings` rows. Users are not stored in Postgres; they come from the fake.
   `set-local-org` writes the machine-wide devstack registry (`~/.humanlayer/dev/default.json`), so other
   worktrees that seed afterwards get this organization too.
4. Waits for the API and the UI dev server.

Logs: `~/.humanlayer/riptide/logs/<stack id>/{fake-workos,mock-stack-api,mock-stack}.log`.

To go back to real WorkOS, run `down` and delete the marked block from `.env`.

## Fixed identity (`identity.ts`)

| What | Value |
| --- | --- |
| User | `user_01FAKELOCALDEVUSER0000000`, `local.dev@humanlayer.localhost`, role `admin` |
| Organization (WorkOS id, `org_id` claim) | `org_01FAKELOCALDEVORG00000000` |
| Organization (`organizations.id`, `internal_org_id` claim) | `0f0e0d0c-0b0a-4a09-8807-060504030201` |
| Client id | `client_fake_workos_local` |
| Port | `9455` (`FAKE_WORKOS_PORT` overrides) |

State lives in `~/.humanlayer/dev/fake-workos/`: the token signing key, the daemon key pair, a placeholder GitHub
App key, and the registered redirect URIs and CORS origins. Nothing there is a real credential.

## Env switches in app code

Each is one optional variable. Unset, nothing changes.

| Variable | Read by | Effect |
| --- | --- | --- |
| `WORKOS_API_HOSTNAME=host[:port]` | `apps/riptide-api/src/lib/workos.ts` (used by `lib/workos-service.ts` too) | The WorkOS SDK, and the JWKS URL derived from it, use `http://host:port` |
| `WORKOS_API_HOSTNAME=host[:port]` | `apps/riptide-electric-proxy/src/auth/effect/workos.service.ts` | Same, for the sync proxy's JWKS source |
| `WORKOS_API_HOSTNAME=host[:port]` | `apps/riptide-electron/src/window/window-security.ts` | Electron lets the window navigate to the fake's authorize and logout URLs (loopback hosts only) |
| `VITE_PUBLIC_WORKOS_API_HOSTNAME=host[:port]` | `apps/riptide-ui/src/integrations/workos/AuthProvider.ui.ts` and `AuthProvider.tsx` | AuthKit uses `http://host:port` |

Token verification is unchanged: the API and the sync proxy still fetch a JWKS and verify RS256 signatures.

## What the `.env` block sets

- Fake WorkOS: `WORKOS_API_KEY`, `WORKOS_CLIENT_ID`, `VITE_PUBLIC_WORKOS_CLIENT_ID`, `WORKOS_REDIRECT_URI`, the two
  hostname switches, and `DEVSTACK_WORKOS_API_BASE_URL` (so `devstack sync` and `devstack status` talk to the fake,
  not to api.workos.com).
- Daemon dev identity: `RIPTIDE_DAEMON_LOAD_CREDS`, `RIPTIDE_DAEMON_USER_ID`, and a generated
  `RIPTIDE_DAEMON_TOKEN_PRIVATE_KEY` / `RIPTIDE_DAEMON_TOKEN_PUBLIC_KEY` pair. `RIPTIDE_DAEMON_ORGANIZATION_ID`
  comes from the devstack block once the organization is seeded.
- Plain-HTTP origins on the stack's own ports, overriding the `https://*.localhost` routes: the API, sync and app
  origins (`VITE_PUBLIC_*`, `RIPTIDE_*`, `RIPTIDE_DAEMON_*`, `APP_ORIGIN`, `RIPTIDE_ELECTRON_RENDERER_URL`) and
  `S3_ARTIFACTS_ENDPOINT`. This avoids Caddy's local CA, which a machine may not trust.
- Placeholders the API needs to start (Stripe, Resend, Slack, GitHub App, Linear, Jira, webhook secrets).

`ANTHROPIC_API_KEY` and `ANTHROPIC_BASE_URL` are set only on the API's tmux window, never in `.env`: the daemon
passes its environment to Claude Code, which would otherwise pick them up.

## Endpoints

| Endpoint | Behaviour |
| --- | --- |
| `GET /sso/jwks/:clientId` | The signing key's JWKS |
| `GET /user_management/authorize` | 302 straight back to `redirect_uri` with a code and the given `state` |
| `POST /user_management/authenticate` | `authorization_code` and `refresh_token` grants; any code or refresh token is accepted |
| `GET /user_management/sessions/logout` | 302 to `return_to`, or a plain page |
| `GET /user_management/users`, `/users/:id` | The fixed user |
| `GET /user_management/organization_memberships`, `/:id` | The fixed admin membership |
| `GET /organizations`, `/organizations/:id`, `/organizations/external_id/:id` | The fixed organization |
| `GET /user_management/invitations` | Empty list |
| `GET /user_management/users/:id/api_keys`, `POST /api_keys/validations` | Empty list, and no key validates |
| `GET`/`POST /user_management/redirect_uris`, `/cors_origins` (also under `/authkit`) | What `devstack sync` registers |
| `POST /fake-anthropic/v1/messages` | Not WorkOS: a canned task title, because the launcher waits for one |
| `GET /__fake/unimplemented` | Counts of the requests answered with 501 |

Everything else returns 501 and is logged as `501 NOT IMPLEMENTED <method> <path>`. Known unimplemented: creating,
accepting and revoking invitations, creating or changing memberships, creating or updating organizations and
domains, the admin portal link, creating and deleting API keys, the device-code grant, and webhooks.

## Known limits

- One user, one organization. Switching organization or creating one does not work.
- Plain HTTP means HTTP/1.1, so a browser opens at most six connections to the sync origin. The app holds more
  live shapes than that, so sync updates can lag by up to a long-poll interval (about 20 seconds).
- `devstack status` fails while the fake is down and the block is in `.env`, because it inspects WorkOS resources.
- `riptide-cloud` is not started and has no switch.

## HTTPS or plain HTTP

`mock-stack.ts up` uses the devstack's `https://*.localhost` routes, which needs Caddy's local CA trusted once (`caddy trust`). Sync then runs over HTTP/2. On a machine where the CA is not trusted, `mock-stack.ts up --plain-http` serves everything on the stack ports over plain HTTP instead; that works but is slow, because HTTP/1.1 allows six connections per origin and the app holds more live sync subscriptions than that (navigating to a page with new subscriptions can wait ten seconds or more).

## The React entry beside the ported one

`apps/riptide-ui/vite.react-entry.config.ts` serves `src/main.tsx` instead of `src/main.ui.ts`. With the mock stack up, from the repo root:

```bash
tmux new-window -d -t riptide-effect-ui-migration -n react -c apps/riptide-ui \
  'set -a; source ../../.env; set +a; export RIPTIDE_UI_PORT=57600 RIPTIDE_UI_TANSTACK_DEVTOOLS_PORT=57601; bun --bun x vite --config vite.react-entry.config.ts'
tmux new-window -d -t riptide-effect-ui-migration -n react-electron -c apps/riptide-electron \
  'set -a; source ../../.env; set +a; export RIPTIDE_ELECTRON_RENDERER_URL=http://127.0.0.1:57600/ RIPTIDE_ELECTRON_USER_DATA_DIR=$HOME/.humanlayer/electrondata/react-reference/userdata RIPTIDE_ELECTRON_CDP_PORT=9223; bun x electron --remote-debugging-port=9223 .'
```

The second Electron window has its own profile, so it signs in again through the fake and starts with default local settings. Both windows use the same API, sync, daemon and database.
