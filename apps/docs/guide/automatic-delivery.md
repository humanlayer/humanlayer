# Automatic delivery

A project owner can choose a delivery default for new accepted work, or the task owner can enable a continuation on an existing launched task. The existing daemon heartbeat drives it with the browser closed; there is no second scheduler or controller.

Implementation → stock Describe PR → independent review → repair and re-review when needed.

After review passes, **Automatic merge** follows the sequence **check merge authorization → merge the PR → confirm the merge on GitHub → archive**.

In **PR with manual merge** mode, you merge the PR. HumanLayer confirms the merge on GitHub before archiving the task.

Review is bounded to three passes across changed heads and restarts. A fresh managed session uses an existing automatic review when available, otherwise independent local QA. Related P0/P1/P2 findings return to the existing branches for repair. Unrelated P2/P3 findings stay in the evidence for follow-up. Unrelated urgent findings, failed or uncertain reviews and exhausted budgets stop for attention. One managed diagnostic recovery session reports the remaining blocker; it cannot reset the budget or override a human checkpoint.

## Project defaults

In Settings → Projects, choose **Delivery default** on your project:

- **PR with manual merge** opens the PR, reviews and repairs it, then waits for your merge before verified archival.
- **Automatic merge** uses the same review/repair loop, merges when the task and repository policies allow, then verifies and archives.

New GitHub projects created in the app default to **PR with manual merge** for coding tasks. For an existing project without a publishing default, choose one in its settings. A new task snapshots its owner's project default at launch. Changing the project later does not alter existing tasks, reviews or budgets. Shared-project defaults do not grant another user merge authority. Explicit task instructions and required human checkpoints still apply.

Both task launchers offer **Inherit project default**, **Local only**, **PR with manual merge**, and **Automatic merge** for eligible project tasks. **Local only** keeps changes in the checkout, including when the project has branch publishing or the older automatic PR handoff enabled. Research and planning sessions stay outside delivery; enrollment waits for an implementation session and the selected host's complete, matching repository materializations. Repository branches, bases and absolute paths come from the task workspace; no manual path configuration is needed. Pending or failed setup remains visible in the existing workspace status and cannot advance delivery.

The stock CLI uses the same settings:

```sh
humanlayer --local api projects v2 update --project-id PROJECT_UUID --delivery-mode pr-only
# Add --delivery-override local-only, pr-only, merge, or inherit to the normal tasks v2 create command.
```

These settings do not install credentials, change worker permissions, or enroll existing tasks. Automatic delivery supports up to 10 GitHub repositories on task branches. Unsupported recipes are rejected at launch with a Local only alternative; they cannot stall the delivery loop. Directory-only launches retain their existing behavior. Task-level initial configuration below remains available for existing tasks.

## Enable a task

Use the existing authenticated CLI for the selected installation. First verify the accepted task, source session, host and exact workspace repository paths. The owner acknowledges the task's merge authority and repository/company policies; this setting does not grant a missing human approval.

```sh
humanlayer --local api tasks delivery configure \
  --task-id TASK_UUID --source-session-id IMPLEMENTATION_SESSION_UUID \
  --mode merge \
  --targets '{"repository":"owner/repo","branch":"task-branch","base":"main","directory":"/absolute/task/workspace"}' \
  --policy-acknowledgement 'Automatic merge is authorized for this accepted task; required human checkpoints are satisfied.'
```

Supply one target object per repository. Inspect state with `humanlayer --local api tasks delivery get --task-id TASK_UUID`. Configuration is owner-only and off by default. It replaces the task's old automatic PR handoff to prevent competing successors. Existing tasks are not enrolled automatically, and the initial configuration cannot reset its review budget. Use `--mode disabled` with the retained configuration arguments to stop new automatic delivery actions. An already submitted GitHub operation can finish; inspect its result before resuming work.

`pr-only` performs review/repair and waits for a manual merge before verification and archive. `archive-only` starts with already merged PRs, obtains independent evidence and never merges. Manual-merge and PR-only task instructions and required human checkpoints remain binding.

## Record an independent post-merge review

When a task is blocked after recovery and the existing host has already observed the tracked PRs merged, the owner can submit a clean independent review of those exact heads. Save the review as a text artifact on that task, including every full reviewed PR head SHA and the applicable verification results. Use the existing authenticated CLI:

```sh
humanlayer --local api tasks delivery submit-post-merge-review \
  --task-id TASK_UUID \
  --review '{"requestId":"UUID","artifactId":"TASK_ARTIFACT_UUID","heads":[REVIEWED_HEAD_OBJECTS],"humanCheckpointsSatisfied":true}'
```

Use the exact heads from the task delivery observation. HumanLayer records the artifact digest and requests a fresh read-only GitHub check from the assigned host. It completes the task only if the heads still match, the work and evidence are unchanged, and owner decisions and approvals are settled. Review history and recovery counts are retained. A rejected request leaves the blocker in place.

If a PR-only task's previous review could not attest a human checkpoint, the owner can reconcile that checkpoint for a newer merged head. Save the owner's decision and supporting evidence as an owner-authored task artifact with the full SHAs from both the previous review and the new merge, then add `"checkpointEvidenceArtifactId":"OWNER_DECISION_ARTIFACT_UUID"` to the review payload. The decision applies to the PR-only delivery and its exact heads. HumanLayer records the idle task revision at submission and checks it and both artifacts again before completion. Open owner requests, pending approvals and other delivery blockers still apply.

## Resume after a failed GitHub check

An enrolled single-repository automatic-merge task can resume once when independent review records failed GitHub Actions jobs as its sole blocker. After the normal recovery session finishes, the owning host observes the same PR and verifies that the named workflow jobs succeeded on the exact reviewed commit. HumanLayer then runs strict checkout inspection and uses one remaining independent review pass. It checks GitHub again before the merge and verifies the merge before archiving.

HumanLayer observes existing check runs. It does not rerun CI or reset the review or recovery budget. A changed PR head, new task activity, open owner decision, unknown writer, review finding, or approval veto still requires attention. Older reviews without structured check evidence remain in attention.

## Local verification when GitHub Actions billing blocks jobs

When an Actions run or check annotation for the exact PR head confirms that a payment issue or spending limit prevented jobs from starting, Describe PR and independent review run the supported checks promptly on the authorized local host. Use repository commands or portable workflow steps for tests, builds, lint and type checks. For a Windows and macOS matrix, run the host-native checks and portable steps from the other jobs. Save the GitHub billing evidence, exact SHA, host OS, commands, results and skipped coverage in the task artifacts. Describe PR includes that record in the PR's **Verification** section. Independent review performs its own verification.

When meaningful local checks pass and independent review is clean, the PR is ready to continue with partial matrix coverage. Report any GitHub or explicit project requirement for hosted verification as a separate gate at the stage where it applies. Existing merge, human approval and deployment requirements apply. A job that started and failed, an unknown CI failure, a failed local check or an absence of meaningful local checks still requires diagnosis.

## Publication and blocker alerts

The board and `humanlayer board` show the separate Describe PR session as queued, running or blocked on the same task. Describe PR stays in Implementation while publication is in progress. A session waiting for approval or capacity can resume and proceed to independent Review after GitHub verification.

On an active task, the owner can opt the task into specific alert routes independently of automatic delivery. Use the Slack automation ID for an enabled automation you own in the task workspace. Find IDs with `humanlayer --local api integrations slack list-automations`. Use the session ID from the task's originating HumanLayer conversation.

```sh
humanlayer --local api tasks delivery configure-alerts --task-id TASK_UUID \
  --routes '{"slackAutomationId":"AUTOMATION_UUID","origin":{"kind":"session","sessionId":"SESSION_UUID"}}'
```

For a task that originated in an existing Slack notification thread, set `origin` to `{"kind":"slack","automationId":"AUTOMATION_UUID"}`. HumanLayer resolves the ready thread for that automation on this task. A route object without a Slack mode replaces the previous bindings. When only one requested route is authorized and available, HumanLayer keeps that route and shows the other gap on a blocked task. When none of the requested routes can be bound, the command returns an error. Pass `--routes '{}'` to clear the bindings. This configuration also works on existing enrolled tasks and preserves the current review budget and evidence. Delivery Off still allows visibility and explicitly authorized alerts.

The task shows each route's outcome. A Slack receipt needs a matching Slack response. A HumanLayer receipt references the notice stored on the originating session. When both routes point to the same Slack thread, a single post supplies both receipts. A missing native session or unsupported external chat, including a Codex conversation, appears as unavailable while any other authorized route still runs. An uncertain Slack result stays unconfirmed so that a lost response cannot cause a duplicate post.

### Standing Slack route for local personal projects

The task owner can authorize a private Slack DM for their tasks in selected personal projects. Eligible active tasks inherit that route, including older tasks and tasks with automatic delivery Off. The local host relay can use the reviewed Slack bridge to deliver these DMs while HumanLayer's native Slack integration is disconnected.

Set `HUMANLAYER_LOCAL_STANDING_SLACK_ALERT_RELAY_FILE` to the absolute path of a host-owned mode-0600 JSON grant file. The grant uses `schemaVersion: 2` and lists the permitted project UUIDs in `projectIds`. It specifies the route ID, HumanLayer organization and owner IDs, loopback app origin, Slack workspace, sender, private DM and recipient, plus the absolute paths to the executable, provider script and provider config file. The provider config uses the same version, route, scope and destination with the path to the reviewed bridge launch configuration. Credentials remain in the bridge's private host configuration. The existing task-specific grant uses its existing format and environment variable.

Use the same organization, owner, route ID, project allowlist and private DM identities in both grant files. Projects with an authorized owner DM notification route in the bridge can receive the current decision or blocker guidance and a linked GitHub issue or PR. Other routes keep the standard notice. Apply an approved grant by atomically installing the matching files and starting the existing local API with the standing route configured. Replace the files and rotate the route ID when changing or repairing the grant. Startup and reconnect reconcile active blockers in batches. Slack retries are limited to confirmed unsent blockers with a newly available or changed route. Delivered and unconfirmed sends keep their existing receipts and blocker identity.

An explicit task Slack route overrides the standing route. Existing empty or origin-only bindings preserve their Slack opt-out, and task mutes take precedence. Change only the Slack mode to keep the existing authorized origin.

An idle managed task that still needs attention after Main recovery, or an idle card with unacknowledged owner input, gets a reminder after 24 hours through its authorized routes. A PR in manual-merge mode gets a notice after the exact reviewed head has been ready for 24 hours and is still waiting to merge. The existing daemon heartbeat rechecks the blocker and uses the authorized Slack and origin routes. Reminders have their own receipts and a persisted 24-hour interval. The task owner can choose **Acknowledge blocker** on the task to stop reminders for that occurrence.

For an unclear blocker, the existing recovery can use GPT-6.2 Sol at high effort when the authorized Codex host advertises that capability. Known blockers keep their existing deterministic reasons. Diagnosis does not extend the review or recovery budget.

```sh
humanlayer --local api tasks delivery configure-alerts --task-id TASK_UUID \
  --routes '{"slackMode":"inherit"}'
humanlayer --local api tasks delivery configure-alerts --task-id TASK_UUID \
  --routes '{"slackMode":"off"}'
```

On a blocked task, the board and board CLI report the effective Slack route and the outcome of each alert. The DM includes a safe task reference, the blocker and the next action so the owner can act while the local board is unreachable. For rollout, verify a confirmed receipt on an ordinary opted-in task with no task-specific Slack binding.

## Task attention

At PRD solution review and the TDD system and program design reviews, the assigned design session records one owner decision for the saved document revision. The board shows the question, recommended answer and next step. Reply to the design session with your answer, then select **Resolve attention** on the task or use the owner CLI to clear that occurrence. Acknowledging the notice only marks it seen. A revised design can request a fresh review; a replay of the original checkpoint preserves its outcome.

The board keeps its workflow columns. Use the Attention filter to find cards that need an owner decision, are blocked in a managed workflow, or are waiting for an external dependency. The card shows the reason, responsible party, next action and follow-up date when known. The board CLI returns the same information as an additive `attention` array. Existing stage, status and delivery fields remain available.

A task owner can record a specific decision they need to make or an external wait. An external wait preserves the task and workflow diagnostics. It does not grant authority to resume or change the existing retry budget. Clear the wait after verifying that the dependency is resolved. Use the current attention ID and revision for edits, acknowledgment and clear operations through the task APIs. Ordinary updates preserve the notice identity. An acknowledgment records that the notice was seen while leaving the next action visible.

Owner decisions get an initial notice on the existing daemon heartbeat once the task is idle. External waits get one notice at the explicitly scheduled date when the task's owner host can check it. The date is optional. While a scheduled follow-up is due, the board and CLI show its assigned host's status and last heartbeat when available (`followUpHost.lastHeartbeatAt` in milliseconds). The card distinguishes a late heartbeat, a confirmed offline host and unavailable host status. Configure authorized Slack and originating-conversation routes using the existing delivery alert settings. Receipts show delivery or gaps per route. The task, authorized native conversation and configured private owner DM show the reason and next action. Other Slack routes receive a task reference and a short alert type. Routine checks preserve card activity time and display the observation time separately. An external wait does not start a recovery session or opt in to the recurring delivery reminder.

Run `humanlayer --local board --attention` to find the task ID and active attention revision. Record exact decisions as owner input. Existing worker approval prompts stay visible as session approvals. For example, a task owner can record a provider dependency with no follow-up date:

```sh
humanlayer --local api tasks attention set --task-id TASK_UUID \
  --attention '{"kind":"external_wait","reason":"Waiting for the provider to confirm supported routes","responsible":"Provider support","nextAction":"Confirm covered routes before scheduling a live pilot."}'
```

Omit `--expected` to open a new occurrence. To edit, pass the current ID and revision as `--expected '{"id":"ATTENTION_UUID","revision":1}'`. Set `followUpAt` in the attention JSON to a Unix timestamp in milliseconds to request one follow-up. Acknowledging an item leaves it visible until it is resolved. An explicit date change schedules a new one-time follow-up. Changing the date does not reset the existing delivery recovery budget.

## Idle implementation

HumanLayer records the next action when implementation stops. On startup and reconnect, it reconciles older active cards in batches. Both boards and the board CLI show current-head verification, the stock Describe PR handoff, or a blocker with the owner's next action. Host and workflow deadlines keep pending work visible when a host stops responding.

For an enrolled task whose implementation session fails after committing, the assigned host first checks for committed work on the authorized branches. A clean checkout with verified commits can proceed to the stock Describe PR handoff, where publication is pinned to those SHAs. Independent review starts only after the matching PR heads are verified. Dirty work, unavailable or conflicting Git evidence, explicit interruption, and a lost session with unknown writer status still require attention. Read-only recovery can be reclaimed after a host restart. The existing review budget and merge policy still apply.

An existing task can enter Review after the stock host inspector verifies the task workspace, repository, branch, and exact PR heads. Independent review, merge, and archival use the existing task authorization and verification gates. Turning delivery off leaves inspection read-only. A legacy Describe PR opt-in can recover a missed handoff using the same task, workspace, and worker admission.

A late heartbeat accepts Describe PR completion recorded before its deadline. If Describe PR or the first review timed out, the next GitHub refresh after Main recovery can hand a published, non-draft PR to strict checkout inspection once. Every authorized target must match. The implementation and task scope must be unchanged, with no unknown writer, outstanding approval or owner hold. A successful inspection starts independent review within the original three passes. A recorded review verdict cannot trigger this recovery. The existing merge policy still applies.

If publication of a PR-only task stopped on a checkout blocker before review, the assigned host can use a later confirmed GitHub merge to resume delivery once. It verifies the local checkout and exact merged heads, then runs the existing independent review and archival checks. Open owner decisions, external waits, unknown writers and existing review gates still require their normal resolution. A failed verification leaves the specific reason on the card. The review budget and Main recovery count carry forward.

For a single PR in PR-only or automatic merge mode that stopped after review, a new merged commit on the same PR can trigger one independent acceptance review. The host must confirm a clean checkout and the exact merged commit. The scope must still match. In automatic merge mode both reviews must allow automatic merge. If the task description changed, the board and reminders flag the updated requirements without copying private text. This uses a remaining review pass and never changes the merged branch. A failed human checkpoint, an active task request, a pending approval or exhausted review passes still stop automatic completion.

When a linked QA request refers to an earlier commit on that PR, the board and reminders identify the merged commit alongside the original request. The task owner retains control of the request. The assignee name and request text never authorize a review or clear a checkpoint.

An untracked link created by HumanLayer for the same task's artifact storage can be present in a clean delivery checkout. Artifact setup during recovery review leaves the repository's ignore file alone. Tracked edits, untracked product files and other links still block delivery.

The 24-hour card tint remains a display cue.

## Credentials and completion

The host uses its existing GitHub CLI access. It checks repository/branch identity, a clean checkout and exact local/remote/PR heads. A normal GitHub merge enforces repository-required protections without another CI polling loop or an admin bypass. Merge commits are preferred when allowed; other repository-supported merge methods are used when necessary. The read-only GitHub App does not receive write permissions.

Review JSON is written through the existing task artifact tool as `delivery-review-SESSION_UUID.json`. The daemon syncs it under the designated session identity; no owner CLI login is copied into workers. The API validates task, host, session and reviewed heads before accepting it.

Only all-merged, independently reviewed task branches with unchanged task work and no active or pending sessions can be archived. Reservations survive restarts; an uncertain merge outcome stops for inspection. Archive uses existing reversible task/session archival and diff-stream cleanup. It does not delete worktrees or history. Both active boards have no Done column; archived tasks remain in archived history and can be restored.

### Complete after manual merge

For a PR-only task, the owner can record a decision when HumanLayer observes a merge at the independently reviewed commit and the review identifies only optional test gaps. The task card lists the merged PR and gaps. The existing authorized Slack route sends a concise notice with the task link. You can keep the task open or give a reason to complete it. Completing asks the assigned host to verify the exact PR and commit again before archival. The archived task retains your rationale and the outstanding gaps. Required checks, missing approvals, newer work, and unidentified blockers still need resolution.

## Restore an archived task

Archival preserves task and session history and worktrees. Restore a task and its associated sessions with the stock CLI:

```sh
humanlayer --local api tasks archive --task-id TASK_UUID --archived false --cascade-to-sessions true
```

Restoring does not reset the delivery review budget or restart archived automatic delivery.

## Adaptive development routing

This local CodeLayer policy is off by default. Set `HUMANLAYER_ADAPTIVE_DEVELOPMENT=1`, `BUILD_TYPE=local`, `HUMANLAYER_LOCAL_ROUTING_ORGANIZATION_ID` and `HUMANLAYER_LOCAL_ROUTING_PROJECT_ID` on the daemon for one approved project. It requires a matching owner, the Codex provider and a visible host catalog with GPT-6.2 Sol xhigh. Leave the flag unset to keep existing model selection. Claude and Fold keep their own models.

Fresh implementation sessions on the project default (GPT-6.2 Sol with inherited or medium effort) send only the task name and prompt to Tev1 on loopback. The input limit is 8 KiB. The classifier has four seconds and must assign at least 80% probability to one category. Unknown, unavailable or malformed decisions retain the configured model. Explicit Sol High stays high. Fast mode, custom Codex endpoints, forks and single-session automation are excluded.

| Scope | Model and effort |
| --- | --- |
| Documentation or small localized fix | GPT-6 Luna High |
| Routine implementation | GPT-6.1 Terra Medium |
| Complex work or managed review on the project default | GPT-6.2 Sol High |
| Repetitive mechanical edits | GPT-6.1 Terra Medium, or a separately authorized OpenRouter Qwen model |
| Failed verification or automatic repair | GPT-6.2 Sol xhigh |

A nonzero exit or timeout from a managed verification command switches the next model call in the same session. No command is replayed. A dirty successful check, cancellation or deferred command does not trigger escalation. Saved session state carries the escalation across a resume. Other resumes keep the configured model and never send prior conversation history to OpenRouter. Ordinary shell commands and external CI are outside this signal. Review and retry budgets, permissions and delivery gates stay unchanged. Check `session.start.codelayer` and `CodeLayer model escalation` in the daemon log for the decision. The task's configured model remains intact.

### Optional OpenRouter access

Only opt in after approving the specific task and the external processing of its full model context, including code, instructions and tool results. Configure the daemon's AgentLayer auth store with an API credential under `openrouter`. Use `HUMANLAYER_OPENROUTER_TASK_ID` for the exact approved task and `HUMANLAYER_OPENROUTER_MODEL` for a pinned tool-capable `qwen/<model>` identifier. Default permissions are required. The adapter requests no data collection, no fallback provider and support for all requested parameters. It rejects redirects and proxy environments. Remove the task grant to revoke future routing. No credential is needed for Codex-only routing.

## Validation and rollout

Parallel admission is off by default. Drain active and queued work before upgrading the API and then the daemon. With matching versions, `HUMANLAYER_PARALLEL_ADMISSION=1` admits up to three independent top-level writers per registered host across CodeLayer, Claude and Fold. Launch and continuation share a single host lock. Admission never launches drafts or authorizes delivery. Each new claim checks macOS memory pressure (normal, warning, critical) or Linux host available memory (at least 25%, at least 10%, below 10%) to allow three, two or one sessions respectively. An unknown reading allows one. Linux host readings do not measure container quotas. Storage limits can only reduce capacity. Existing work continues when pressure rises. Legacy CodeLayer claims without a writer capacity retain the two-writer limit.

The API keeps the winning attempt ID for each admitted session. A retry after a lost response can recover only that same reservation. Before sending an admitted prompt, the daemon subscribes to interrupts and confirms that the API still recognizes the same claim and event count. Apply the session run claims migration before updating the API. Keep admission off until the API and daemon match.

Overlap requires distinct, materialized single-repository worktrees with a verified checkout and branch. A shared workspace, checkout, branch, external deliverable or branch-as-base dependency blocks overlap. The API compares external IDs, ticket IDs and URLs independently, including GitHub issue URL aliases. Identical normalized task names in the same repository also wait. This prevents concurrent duplicates with matching metadata, but cannot detect paraphrases or predict file edits on independent branches. Legacy and multi-repository workspaces, linked dependency directories and incomplete evidence serialize. The daemon logs admission wait reasons without replacing session or delivery status. Executor-internal agents, dependencies not represented in workspace metadata, and distinct registrations of the same physical machine are not covered by these limits. Validate a mixed host in isolation before activation. Use only one registration for the same physical machine.

CodeLayer Bash calls explicitly select ordinary execution or verification. With parallel admission enabled, managed verification commands share one queue per daemon, including subagents. Otherwise each checkout has its own queue. Native Claude and Fold build commands run outside this CodeLayer queue. Ordinary tools remain concurrent. The verification runtime sets `HUMANLAYER_VERIFICATION_CONCURRENCY` to 2 by default for local Turbo/Vitest workers and verification compiler jobs. Root build/typecheck/unit-test scripts apply the Turbo cap only when this variable is explicitly set; hosted CI retains its prior Turbo and Vitest defaults otherwise. Local Vitest defaults to 2 workers. Do not background multiple checks inside a shell command.

Verification records command, directory, scope, finding generation, exact Git revision and outcome in the worktree's Git metadata, scoped to the task. Only the Describe PR session may reuse a successful clean unchanged revision; changed commits, dirty inputs, new affected findings, failures, timeouts and cancellations require execution again. Independent QA runs its own checks. The billing fallback above applies to PR readiness. Explicit hosted verification requirements and the existing authorization for publication, merge, archive and production promotion still apply.

On Bash timeout or cancellation, CodeLayer tracks owned descendants by ancestry and process identity, including children in other process groups. It sends termination signals without suspending workers, escalates after a bounded grace period even if the shell exited, and waits for cleanup before returning. On macOS the daemon checks each recorded start time and uses a kernel-checked PID version for signal delivery. If inspection fails, it still attempts cleanup of previously identified children and reports the failure. A process group, PID journal or matching command name alone never establishes ownership. Process inspection must be available; unavailable inspection fails before command launch rather than pretending cleanup is safe.

Source tests cover exact-head merge, required repository protections, optional/no-CI checks, finding triage, bounded repairs, duplicate callbacks, stale inputs, restart uncertainty, daemon artifact reporting and archive. A successful source test does not prove a deployed canary. Record the deployed revision and an actual opt-in task's review, PR, merge and archive before describing an installation as live end to end.

For another repository, reuse its HumanLayer project, verify worker clone/push/PR/merge access and test commands, and explicitly enroll accepted work. Extend the read-only App installation separately when its PR visibility is needed. No new App, key, VM or deferred H#16/O#893 branch is required for this stock path.

On macOS, process inspection uses the installed Command Line Tools or Xcode Python directly, avoiding the `/usr/bin/python3` launcher’s `xcrun` cache writes inside a sandbox. Other installations can set `HUMANLAYER_PROCESS_INSPECTOR_PYTHON` to an absolute non-launcher Python path. Process-metadata access must still be authorized by the installed sandbox; this setting does not change its permissions.

A confirmed macOS inspector timeout gets one retry with a five-second deadline. Permission failures are not retried; persistent failures retain subprocess code, signal and diagnostic text, and no command starts without a successful ownership inspection.

## Local storage limits

Set `HUMANLAYER_STORAGE_ROOT` in the daemon environment to an existing absolute, private scratch directory on the same volume as the worktrees. Leave it unset to disable admission control. The daemon checks available space before each managed workspace setup stage and each new CodeLayer verification command. Existing validated task worktrees remain reusable on retry. Matching verification evidence can still be read under pressure.

- At 140 GB free or above, up to two setup stages or verifications can run per daemon. The same limit applies on watch, from 100 to 140 GB.
- From 60 to 100 GB, one setup stage or verification at a time can run per daemon. Compiler concurrency drops to one for new checks. Optionally point `HUMANLAYER_STORAGE_STATUS` at Sentinel's local retention status JSON. A forecast of less than 24 hours until full, observed within the past two hours, also activates this limit.
- Below 60 GB, including emergency conditions below 30 GB, or if the volume cannot be measured, setup waits and checks again every minute. Archiving cancels the wait. A deferred verification returns its reason to the agent. No command runs, and it cannot count as a pass. Retry when space is available. Ordinary commands and running processes remain available for recovery.

Each verification gets its own temporary directory. The daemon removes empty directories on exit. Nonempty successful results get a private completion marker for Sentinel to check against age, process and ownership safeguards. Failed, interrupted or abandoned output follows normal scratch retention. Save deliverables outside scratch.

For local CodeLayer verification on macOS, set `HUMANLAYER_VERIFICATION_BUN` to the trusted Bun executable
and `HUMANLAYER_VERIFICATION_BUN_OWNER` to the absolute Git metadata directory for the enrolled HumanLayer clone.
Keep `BUN_INSTALL_CACHE_DIR` on the same volume as the task checkouts. The Bash tool accepts `dependencies=humanlayer-bun`
for one-shot verification in the current task checkout. It reuses an existing installation or stages an isolated
copy-on-write installation from the persistent package cache. The lockfile and installation inputs must match
the configured clone's trusted main branch for a new installation.

When the verification command finishes, HumanLayer rechecks the files it created and their open handles before retiring
that installation. It preserves existing dependencies, altered or in-use trees and outputs of cancelled or interrupted jobs.
Save durable output outside generated dependency directories and do not leave background checks running.

Optionally set `HUMANLAYER_STORAGE_HANDOFF` to a separate existing private directory for archive review records. The owning host records the task, directory, repository and reviewed merged heads after automatic delivery reaches archived status. A record is only a review hint. Recheck current task state, local changes, live references and exact publication before removing anything. The daemon never removes a worktree. Unset the variables to disable these features on the next daemon launch.
