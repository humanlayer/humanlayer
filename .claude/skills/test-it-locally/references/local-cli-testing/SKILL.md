---
name: local-cli-testing
description: Guide local HumanLayer CLI login and create local test tasks and sessions
---

# Local CLI Testing

Test Riptide API flows through `apps/cli` without the UI.

## Login (Interactive)

### Existing Mac local-evaluation setup

Use the existing project-backed `humanlayer` wrapper. It runs the source CLI with `--dev`, disables `.env` loading, and uses the evaluation session directory. For a worktree patch, keep the wrapper's Bun and exported configuration, but invoke the worktree's `apps/cli/src/index.ts` instead. Use the same configuration and session directory for login and every follow-up command. Do not copy or read the session file.

Check `DEV_API_ORIGIN` before starting device login. On the existing Mac setup it is `http://127.0.0.1:51971`, distinct from the UI, cloud, sync, and default dev API ports:

```bash
curl --noproxy '*' --fail --silent --show-error --max-time 5 --output /dev/null http://127.0.0.1:51971/health
```

An unregistered task worktree does not mean the separately managed evaluation API is down. If the probe fails, use [Evaluation API recovery](#evaluation-api-recovery) before attempting login. Do not create a competing stack, restart shared Caddy, or use a daemon to supply CLI auth. Browser approval alone does not prove the API is reachable or that the CLI saved the session.

Run `humanlayer login` in a private terminal. Use the existing account and select **HumanLayer Local Evaluation** in the CLI. Wait for `Login successful.` and then run these commands as separate processes. Do not share the device challenge or record the command outputs containing account or board data.

```bash
set -o pipefail
workos_org=$(humanlayer api auth user info | jq -er '.workosOrganizationId') &&
  humanlayer api auth user organizations list | jq -e --arg org "$workos_org" 'any(.organizations[]; .organizationName == "HumanLayer Local Evaluation" and .organizationId == $org)' &&
  humanlayer board | jq -e 'type == "object" and (.columns | type == "array")'
```

Compare the membership ID with `workosOrganizationId`; user info's `organizationId` and the list's `activeOrganizationId` are internal IDs.

#### Evaluation API recovery

The existing Mac checkout is `/Users/alberto/Codex/Projects/humanlayer`; its `.devstack.json` identifies stack `local-evaluation`. The CLI wrapper points to that checkout. The source launch target for its API is the host-side `@humanlayer/riptide-api` package, not an `api` service in `docker-compose.yaml`. Keep this original checkout and its existing environment; the task worktree is only for testing the CLI patch.

Check the endpoint without logging its response body:

```bash
curl --noproxy '*' --fail --silent --show-error --max-time 5 --output /dev/null --write-out 'HTTP %{http_code}\n' http://127.0.0.1:51971/health
```

- HTTP 200: the API is healthy. Leave it running and continue login verification.
- HTTP 503: the API is responding, but its health-query database access failed. Diagnose the existing API and backing services; do not start a second API.
- Connection refusal or timeout: have the stack maintainer check the existing API process and its supervisor. Neither proves that the process exited. Do not infer process ownership from a missing task devstack or tmux session.

Use the existing supervisor's recovery action when one owns the API. If the maintainer confirms that the API process exited and no supervisor will race a replacement, the source-level API-only recovery command is:

```bash
set +x
RIPTIDE_API_PORT=51971 bun --bun --cwd /Users/alberto/Codex/Projects/humanlayer/apps/riptide-api run dev
```

Run this in the existing Mac stack's launch environment with its existing Bun installation, under the maintainer's service supervision or persistent private terminal. The package's `dev` script loads the original checkout's root `.env` and watches `src/index.ts`. Do not print, copy, replace, or edit that configuration. `RIPTIDE_API_PORT` selects the wrapper's API endpoint instead of the source default `8700`. This command starts only the API, not Caddy, the daemon, or another devstack; normal API startup and reconciliation still run.

Repeat the health probe in another private terminal and require HTTP 200 before login. If startup fails or the endpoint stays unhealthy, stop and diagnose the same stack rather than spawning more processes. Do not kill an unknown listener, run `devstack sync` from the task worktree, reseed or recreate containers, or run the full `riptide` launcher as an API-only fix. No specific LaunchAgent label or tmux supervisor has been verified for this setup; if ownership cannot be confirmed, escalate to the stack maintainer instead of guessing a restart command. The command is source-backed, not a claim that a stop/start recovery was tested against the healthy shared service.

### Other local CLI setups

The local CLI defaults to WorkOS device auth, so no callback URL is required. Loopback PKCE is opt-in with `HUMANLAYER_CLI_AUTH_METHOD=loopback`; if using it, add the exact redirect URI `http://localhost:39173/callback` in WorkOS, or set `HUMANLAYER_CLI_AUTH_PORT=<port>` and add the matching exact URI.

Ask the user to run:

```bash
WORKOS_CLIENT_ID="$(grep '^WORKOS_CLIENT_ID=' .env | cut -d= -f2-)" \
DEV_API_ORIGIN=http://localhost:8700 \
DEV_SYNC_ORIGIN=http://localhost:8888 \
bun --bun apps/cli/src/index.ts --dev login
```

If `400 invalid client`, confirm `WORKOS_CLIENT_ID` is the public WorkOS client id for the target environment.

Verify:

```bash
WORKOS_CLIENT_ID="$(grep '^WORKOS_CLIENT_ID=' .env | cut -d= -f2-)" \
DEV_API_ORIGIN=http://localhost:8700 \
DEV_SYNC_ORIGIN=http://localhost:8888 \
bun --bun apps/cli/src/index.ts --dev api sync online-hosts --limit 5
```

## Create Task

```bash
WORKOS_CLIENT_ID="$(grep '^WORKOS_CLIENT_ID=' .env | cut -d= -f2-)" \
DEV_API_ORIGIN=http://localhost:8700 \
DEV_SYNC_ORIGIN=http://localhost:8888 \
bun --bun apps/cli/src/index.ts --dev api tasks create \
  --name "Task Name" \
  --slug "task-slug" \
  --default-working-directory "$PWD" \
  --workflow-type outline_only \
  --worktree-timing later
```

Workflow types: `rpi`, `outline_only`, `prd_tdd`, `oneshot` (omit for freeform)
Worktree timing: `now`, `later`, `never`

## Upload Artifact

```bash
WORKOS_CLIENT_ID="$(grep '^WORKOS_CLIENT_ID=' .env | cut -d= -f2-)" \
DEV_API_ORIGIN=http://localhost:8700 \
DEV_SYNC_ORIGIN=http://localhost:8888 \
bun --bun apps/cli/src/index.ts --dev api uploads upsert-text \
  --task-id "TASK_ID" \
  --file-name "ticket.md" \
  --content "Ticket content here"
```

## Launch Session

```bash
WORKOS_CLIENT_ID="$(grep '^WORKOS_CLIENT_ID=' .env | cut -d= -f2-)" \
DEV_API_ORIGIN=http://localhost:8700 \
DEV_SYNC_ORIGIN=http://localhost:8888 \
bun --bun apps/cli/src/index.ts --dev api sessions launch \
  --task-id '"TASK_ID"' \
  --title '"Session Title"' \
  --text "use the rpi:create-structure-outline skill" \
  --working-directory "$PWD" \
  --host-id "HOST_ID" \
  --coding-agent claude \
  --provider anthropic \
  --model haiku \
  --permissions-mode bypass
```

## Inspect Results

```bash
WORKOS_CLIENT_ID="$(grep '^WORKOS_CLIENT_ID=' .env | cut -d= -f2-)" \
DEV_API_ORIGIN=http://localhost:8700 \
DEV_SYNC_ORIGIN=http://localhost:8888 \
bun --bun apps/cli/src/index.ts --dev api sync sessions --task-id "TASK_ID" --limit 10
```

SQL for debugging:

```bash
docker compose exec postgres psql -U postgres electric -c \
  "SELECT s.id, s.status, t.workflow_type, t.worktree_timing FROM sessions s JOIN tasks t ON t.id = s.task_id WHERE s.id = 'SESSION_ID';"
```

## Troubleshooting

- `invalid client` → use `WORKOS_CLIENT_ID` instead of `VITE_PUBLIC_WORKOS_CLIENT_ID`
- No online host → launch local daemon first
- Session stays queued → verify `--host-id` is online
