# Durable agent runtime — spec & definitions

> Home for the entities this module introduces. Adapted from PR #89
> (`keurcien/agent-runtime`) to the current `main`; run *records* moved from
> Redis to Postgres in the `add_runs_table` migration. Naming follows
> `backend/CONVENTIONS.md`.

## Why this exists

Before this module, a run was pinned to the SSE request:
`POST /threads/{thread_id}/runs/stream` called `Agent.stream(...)` and piped
`astream` straight to the response. If the browser disconnected the turn was
lost — no server-side **Stop**, no re-attach, no recovery if the process died
mid-run.

The durable runtime makes a **run** a first-class entity with its own
lifecycle, an append-only event log, and a control channel. The HTTP request
becomes a thin *subscriber*: it relays the run's event log to the client and
can drop without affecting the run. This is also the substrate the **trigger**
feature enqueues onto (see `trigger-feature-plan.md`).

## What is a run?

A **run** is a single execution of an agent over a thread — one turn. It is
created from either a new human input or a HITL resume command, and it produces
the next LangGraph checkpoint for that thread.

A run is **not** where conversation state lives. Durable conversation state
stays in the LangGraph Postgres checkpoint (keyed by `thread_id`); the run is
the *execution envelope* around producing the next checkpoint. Long-term
telemetry (cost/tokens) goes to Langfuse, as today.

## What lives where

Storage is split by **data lifetime**, not by module:

| Concern | Store | Why |
| --- | --- | --- |
| Run record: status, replay params (`input`/`command`/`config_overrides`), error, timestamps | **Postgres** (`runs` table, `RunDB`) | durable — powers `threads.last_run_status`, trigger run history, and failure reproduction; pruned after `RUN_RETENTION_DAYS` |
| Queue + per-thread mutex | **Postgres** | claiming is an atomic `SKIP LOCKED` UPDATE; "one running run per thread" is a partial unique index (`uq_runs_one_running_per_thread`) |
| Protocol event log (stream/reattach) | **Redis Stream** | per-token appends; TTL'd — it's a replay window, not a record |
| Cancel signal | **Redis list** | transient coordination |
| Worker liveness | **Redis key** (`SET … EX`) | a heartbeat every 5s would be MVCC dead-tuple churn in Postgres; a self-expiring key makes "silent = dead" free |
| Dispatcher liveness | **Redis key** (`run:dispatchers:alive`) | one shared key, refreshed by every live dispatcher, so the reaper can tell "nothing is dispatching" from "dispatchers are busy" |

On a terminal transition, `RunService.finalize` updates the run row **and**
stamps `threads.last_run_status` in one transaction — the run outcome and the
thread badge can never disagree. Relationship: a `ThreadDB` has many `RunDB`
rows (`ondelete=CASCADE`); the worker reloads the thread and calls the existing
`Agent.build(thread, db)` to execute — the durable layer wraps `agent.py`, it
does not replace it.

## Lifecycle (`RunStatus`)

State names match the LangGraph Server v1 wire shape (the JS SDK already speaks
them), plus `cancelled` for auxilia's explicit Stop:

| Status        | Meaning                                                        | Terminal |
| ------------- | -------------------------------------------------------------- | -------- |
| `pending`     | created, not yet claimed by a dispatcher                       | no       |
| `running`     | a worker claimed it and is streaming                           | no       |
| `interrupted` | paused on a HITL approval (`__interrupt__` pending)            | yes\*    |
| `success`     | completed cleanly                                              | yes      |
| `error`       | failed (exception, stream error, or reaped after dead liveness) | yes      |
| `timeout`     | exceeded `RUN_MAX_DURATION_SECONDS`                            | yes      |
| `cancelled`   | stopped via the control channel                                | yes      |

\* `interrupted` is terminal *for this run*: resuming creates a **new** run
(carrying the `Command(resume=...)`), matching how the graph checkpoint works.

The legal-transition table lives in `state.py` as the single source of truth;
the repository derives its SQL guards from it (claim: `WHERE status='pending'`;
finalize: `WHERE status IN legal_source_statuses(target)`, so e.g. a `pending`
run can be reaped to `error` but never reported `success`, plus an optional
`expected` guard for cancel/reap-vs-claim races).

```mermaid
stateDiagram-v2
    [*] --> pending: POST /runs (enqueue)
    pending --> running: dispatcher claim (SKIP LOCKED)
    pending --> cancelled: Stop before dispatch
    pending --> error: reaped (queued zombie)
    running --> success: stream completed
    running --> interrupted: HITL approval pending
    running --> error: exception / stream error / reaped (dead liveness)
    running --> timeout: RUN_MAX_DURATION_SECONDS exceeded
    running --> cancelled: Stop via control channel
    interrupted --> [*]: resume creates a NEW run
    success --> [*]
    error --> [*]
    timeout --> [*]
    cancelled --> [*]
```

### Execution is at-most-once — reaped runs are never retried

A run that fails, times out, or is reaped is finalized, full stop. Nothing
re-queues it, and that is deliberate: an LLM turn is not idempotent (it has
already streamed tokens to the user, called tools with side effects, and spent
budget), so a redelivery could double-send an email or double-charge a customer.
Recovery is a user action — the user sends again, creating a new run.

Contributors arriving from Celery, SQS or similar will assume at-least-once
delivery with automatic retries. There is no `max_retries`, no dead-letter queue,
and no backoff, because there is no retry.

## Module layout (`app/runtime/runs/`)

Layered like the rest of the backend (router → service → repository); the router lives in `app/runtime/api/` so this package is the lifecycle alone:

| File            | Holds                                                                                   |
| --------------- | --------------------------------------------------------------------------------------- |
| `state.py`      | `RunStatus` enum + `transition()` table — *defines a run's lifecycle*                   |
| `models.py`     | `RunDB` — the Postgres run record (String PK to match `threads.id` and Redis keys)      |
| `repository.py` | `RunRepository` — SQL: create/get/list, `claim_next` (SKIP LOCKED), guarded `finalize_run`, reaper worklists, `prune_terminal` |
| `keys.py`       | every Redis key builder — the one place the key schema is written down                  |
| `events.py`     | `RunEventStream` — Redis Streams: `publish(event)` / `subscribe(last_event_id)` / `publish_end(status, error)` |
| `control.py`    | `RunControl` — cancel signal (Redis list, polled via non-blocking `LPOP`)               |
| `liveness.py`   | `RunLiveness` — self-expiring heartbeat key                                             |
| `worker.py`     | `RunWorker` (executes one claimed run) + `RunDispatcher` (claim-poll loop, semaphore)   |
| `delivery.py`   | `DeliveryConsumer` protocol + `DeliveryFactory` type — the push-delivery seam           |
| `reaper.py`     | `RunReaper` — periodic orphan recovery + daily retention prune                          |
| `service.py`    | `RunService` — orchestrates Postgres + Redis; the public API                            |
| `schemas.py`    | `RunResponse`, `RunCreate` — DTOs                                                       |
| `../api/runs_router.py` | HTTP surface (create / invoke / get / cancel / list / active); live streaming is `../api/protocol_router.py` |
| `settings.py`   | `RunSettings` — concurrency, max duration, TTLs, heartbeat, retention                   |

Deliberate deviation from the standard layering: `RunService` does **not**
extend `BaseService` and every verb opens its own short `AsyncSessionLocal()`
transaction instead of riding `get_db` — the service is called from outside any
HTTP request (worker, reaper, Slack, trigger scanner), and even router calls
must commit before the response starts streaming. Documented here so the
deviation is intentional, not drift.

## Postgres schema (`runs`)

`RunDB`: `id` (String PK, uuid4), `thread_id` (FK → threads, CASCADE),
`user_id` (FK → users, CASCADE), `status`, `multitask_strategy`, `trigger`,
`error`, and the JSONB replay params `input` / `command` / `config_overrides` /
`output_schema` / `delivery`, plus `created_at` / `updated_at`.

Indexes:

- `ix_runs_thread_id_created_at` — run history per thread.
- `uq_runs_one_running_per_thread` — partial UNIQUE on `(thread_id) WHERE
  status = 'running'`: the per-thread mutex, transactional, no TTL races.
- `ix_runs_active` — partial on `(status, user_id) WHERE status IN
  ('pending','running')`: dispatcher claim + `/runs/active` poll + reaper.

## Redis key schema (`keys.py`)

| Key                    | Type   | Contents                                       | TTL              |
| ---------------------- | ------ | ---------------------------------------------- | ---------------- |
| `run:{run_id}:events`  | stream | append-only protocol events (`{"data": "<json>"}`; the last entry also carries `end: 1`) | 1h after finish  |
| `run:{run_id}:control` | list   | cancel signal (polled via non-blocking `LPOP`) | 1h after finish  |
| `run:{run_id}:alive`   | string | worker heartbeat                               | self-expiring    |
| `run:dispatch:wake`    | list   | wake tokens, one per create/finalize (`LPOP`ed by every dispatcher pass that holds a free slot, except one whose Postgres fallback is already due), capped at 32 | `RUN_TTL_SECONDS` |
| `thread:{thread_id}:latest_run` | string | id of the thread's newest run, compared by stream sessions before they query Postgres | `RUN_TTL_SECONDS` |

The event-stream entry IDs (Redis Stream `XADD` ids) are the **resume cursor**:
`subscribe(last_event_id)` does `XREAD` from that id, so reattach replays only
what the client missed. They are also the client-visible `event_id`, and
`seq` is a JS-safe monotonic encoding of them (`protocol/wire.py`) — so replay
cursors need no producer-side counter shared between the worker and
`finalize`.

## Event protocol

The worker runs `Agent.stream(...)`, which drives the graph through
langgraph's `astream_events(version="v3")` and yields **Agent Streaming
Protocol** events (`{method, params}` — `messages` / `tools` / `values` /
`lifecycle` / `input.requested`, see `app/runtime/protocol/emit.py` for the
publish-side policies). Each event is JSON-encoded and `XADD`'d to
`run:{id}:events`, one event per entry. The protocol stream endpoint
(`POST /threads/{id}/stream/events`, `app/runtime/api/protocol_service.py`) relays
the stored events through the session's channel/namespace filter, wrapping
each in the wire envelope `{type: "event", event_id, seq, method, params}`;
the Slack consumer reads the same entries. Nothing is translated on read.

The **terminal entry** is the root `lifecycle` event for the run's terminal
status (`success`/`cancelled` → `completed`, `interrupted` → `interrupted`,
`error`/`timeout` → `failed` with the record's error text), flagged with the
format-agnostic `end` field; subscribers stop when they read it. It is
published by `RunService.finalize` — never by the worker's stream — so the
worker, the reaper and an expired-log reattach all end a run with exactly one
terminal from the same source of truth. Reattach to an already-finished run
replays the whole log including the terminal. Reattach *after the log expired*
(>1h) yields a synthetic terminal built from the Postgres record — the record
outlives the log. A stream failure propagates out of `Agent.stream`; the
worker finalizes the run as `error` with the root-cause message.

## Execution flow

1. `RunService.create(thread_id, input|command)` → INSERT `RunDB(status=pending)`.
   `reject` strategy: a same-transaction check refuses a thread with a
   pending/running run. Returns the record (HTTP layer captures `run_id` →
   `X-Run-Id`). After the commit it signals: a wake token on
   `run:dispatch:wake` and the thread's `latest_run` marker (best effort —
   the fallback polls below cover a lost signal).
2. A `RunDispatcher` (one per process, started in `lifespan`) pops a wake
   token every `RUN_WAKE_POLL_SECONDS` and calls `claim_next()` on a token,
   right after a successful claim (drain), or every
   `RUN_CLAIM_FALLBACK_SECONDS` regardless: an atomic
   `UPDATE … WHERE id IN (SELECT … FOR UPDATE SKIP LOCKED)` that moves the
   oldest claimable pending run to `running`. A pending run is claimable only
   while its thread has no running run — that's the whole of the `enqueue`
   strategy. Claims are single-row on purpose (a multi-row claim could pick two
   pendings of the same thread and trip the unique index); a cross-instance
   collision on the index is treated as "nothing to claim".
3. `RunWorker.run(record)` (already claimed):
   - stamp the liveness key, start the heartbeat task.
   - open its own `AsyncSessionLocal`, `Agent.build(thread, db)`, iterate
     `agent.stream(...)`, `events.publish(event)` each protocol event (through
     `BufferedEventPublisher`); concurrently watch the control channel — a
     cancel signal cancels the stream task.
   - finalize: pick terminal status (interrupted if `__interrupt__` pending,
     else success / error / cancelled / timeout) →
     `RunService.finalize`: one transaction (run row + `threads.last_run_status`),
     then the terminal lifecycle entry + TTL the Redis ephemera, then a wake
     token (the freed thread may make an `enqueue` run claimable).
4. Subscribers (a protocol event-stream session on the thread, or the Slack
   consumer) read from a cursor and relay until the terminal entry.

Distribution: any instance's dispatcher can claim any run; the partial unique
index keeps a thread to one running run cluster-wide. Cluster capacity =
`instances × RUN_WORKER_CONCURRENCY`.

## Push delivery (sources with no client connection)

Most consumers **pull**: an HTTP request rides the event log (the protocol
event-stream session) and can drop without affecting the run. Slack has no
client connection to ride, so it is **pushed**: the worker spawns a
`DeliveryConsumer` that subscribes to the run's event log and relays each event
to the channel.

- A run carries an opaque `delivery` descriptor (`RunDB.delivery`); `None`
  means pull. The schema is owned by the channel (Slack writes
  `{"channel": "slack", "channel_id": "C…", "thread_ts": "…", "slack_user_id": "U…", "team_id": "T…"}`),
  not by this module — `app/runtime/runs` never imports `app/integrations`.
- The composition root (`main.py`) injects a `DeliveryFactory` into
  `RunDispatcher` → `RunWorker`. The worker builds a consumer from the claimed
  record (if the factory returns one) and runs it concurrently with the stream,
  awaiting it after `finalize` publishes the terminal entry.
- Delivery is best-effort: a consumer crash is logged and never changes the run's
  terminal status.
- The Slack consumer (`app/integrations/slack/consumer.py`) decodes the stored
  protocol events (`SlackProtocolAdapter`: root-namespace AI text deltas, and
  each root tool call that runs as a step of one collapsed plan block — a
  subagent is the one `task` step that runs it, and a call waiting on an
  approval gets its step only once the resumed run executes it), streams them through
  `chat.startStream`/`appendStream`/`stopStream`, and once the log ends reads
  the terminal status off the durable record (the protocol terminal folds
  `cancelled` into `completed`; the record tells them apart) to post approval
  cards (interrupted) or the auxilia link (success).

## Multitask strategy (per thread)

`reject` (default) — creating a run while one is pending/running for the thread
raises `DomainValidationError`. `enqueue` — the new run waits as `pending`; the
claim query skips it until the thread's running run finalizes. No requeue loop,
no backoff — waiting is a property of the data.

`interrupt` — under the per-thread creation lock (taken by every strategy,
with `created_at` stamped past it so claim order is creation order), the
thread's pending runs are cancelled in the same transaction as the new run's
insert; its running run is signalled after the commit (a failed signal is
logged: the new run then just waits for it). The new run is claimed once the
cancelled run finalizes; whatever that run checkpointed stays (dangling tool calls are
patched by the harness, as after a Stop). Any cancel (Interrupt, Stop, the
wall-clock cap) also saves the root answer as far as it streamed:
`Agent.stream` catches the `CancelledError` and, shielded, writes the
`ProtocolEmitter.streamed_answer()` — visible text only, under its streamed
id, `response_metadata.stop_reason = "interrupted"` — unless the checkpoint
already has that id. The worker awaits the cancelled task before `finalize`,
so the save lands before the next run can be claimed. `rollback` is not offered.

The web client sends the strategy as `run.start`'s `multitaskStrategy`. A
message sent while a turn runs waits in `useThreadSession`'s own queue (at
most 2, shown above the composer) — not the SDK's client-side `enqueue`
queue, which only queues behind a run the page itself started. The head is
sent with `enqueue` once the turn ends (not while an approval is pending);
a queued message's "Send now" sends it with `interrupt`. Once any newer `interrupt` run
exists (even behind a queued one), protocol sessions stop relaying the old
run's log
(checked every 0.25s while it streams): its remaining tokens would render
after the user's new message, and its terminal would settle the client's
watch, which is armed before the new run is dispatched. Cutting it off, the session sends one root `values`
snapshot listing the thread's messages plus every message the old run
streamed (empty stubs; the client keeps its streamed copy). The new run's
first snapshot lists only what was checkpointed, so the client drops what
was not saved (a reasoning-only or half-streamed tool-call message; a saved
answer is listed again and stays) — it removes a message only when a snapshot that listed it no
longer does.

## Thread status (`threads.last_run_status`)

The outcome of a thread's most recent run, stamped in the same transaction as
the run's terminal update. `NULL` = no finished run recorded (pre-migration
threads; no backfill). The frontend badges `error`/`timeout` in the sidebar,
suppressed while the thread has an active run; "busy" is deliberately **derived**
from the `/runs/active` poll, never stored (a stored busy flag would go stale
with its worker — cf. LangGraph Server's `ThreadStatus`, which we project, not
copy).

## Reaper

`RunReaper` runs periodically (sibling of the dispatcher, started in `lifespan`):

- `running` whose liveness key is gone AND whose last transition is older than
  `RUN_HEARTBEAT_TIMEOUT_SECONDS` (grace for the claim → first-stamp gap) →
  `error` via `finalize` (terminal entry + thread stamp included). **Death must be
  observed on two consecutive sweeps.** The liveness key is the only evidence,
  and a Redis restart makes every key missing at once; a single-sample rule
  would mass-reap a whole cluster of healthy streaming runs. Confirming costs
  one reaper interval of extra latency on a genuinely dead run.
- `pending` older than `RUN_PENDING_TIMEOUT_SECONDS` **whose thread isn't
  busy**, and **only while no dispatcher in the cluster is alive** → `error`
  (queued zombie). A pending run behind a running one is a legitimate `enqueue`
  waiter, however old — and so is every run queued behind a saturated worker
  pool, which has exactly the same shape (a burst of trigger firings, each on a
  fresh thread, produces it). The `run:dispatchers:alive` key is what separates
  the two. Deliberate trade-off: a dispatcher that is alive but wedged leaves
  pending runs un-reaped — a supervision problem, and much cheaper than killing
  runs that were about to run.
- `interrupted` is never reaped.
- Daily retention pass: DELETE terminal rows older than `RUN_RETENTION_DAYS`.
  Safe by construction — `threads.last_run_status` is denormalized, so pruning
  never breaks the badge.

## Settings (`RunSettings`, env-prefixed)

| Env                              | Default | Meaning                                           |
| -------------------------------- | ------- | ------------------------------------------------- |
| `RUN_WORKER_CONCURRENCY`         | 8       | max concurrent runs per process                   |
| `RUN_MAX_DURATION_SECONDS`       | 1800    | wall-clock cap per run (0 disables)               |
| `RUN_WAKE_POLL_SECONDS`          | 0.5     | idle dispatcher Redis wake-token poll (dispatch latency) |
| `RUN_CLAIM_FALLBACK_SECONDS`     | 10      | Postgres claim / stream-session check without a signal |
| `RUN_STREAM_IDLE_TIMEOUT_SECONDS` | 300    | a stream session ends after this long with no run to relay (0 disables) |
| `RUN_HEARTBEAT_INTERVAL_SECONDS` | 5       | worker liveness stamp cadence                     |
| `RUN_HEARTBEAT_TIMEOUT_SECONDS`  | 30      | liveness key TTL / reaper grace for `running`     |
| `RUN_PENDING_TIMEOUT_SECONDS`    | 600     | reaper threshold for stuck `pending`              |
| `RUN_TTL_SECONDS`                | 3600    | Redis retention for a finished run's event log    |
| `RUN_RETENTION_DAYS`             | 90      | Postgres retention for terminal run rows          |
| `RUN_DISPATCHER_ENABLED`         | true    | run the in-process dispatcher + reaper            |

`RUN_CLAIM_INTERVAL_SECONDS` (the old 0.5 s Postgres poll) is no longer read —
`RunSettings` ignores unknown variables, so a deployment that tuned it silently
gets the defaults above: sub-second dispatch now comes from the Redis wake-up,
and Postgres is polled only every `RUN_CLAIM_FALLBACK_SECONDS`.

## Deployment (portable; Cloud Run focus)

The dispatcher + reaper are background loops, so the process must keep CPU when
not serving requests:

- **Cloud Run**: `--no-cpu-throttling` + `--min-instances >= 1`
  (`--execution-environment=gen2`). Not GCP-specific config in the app — just an
  always-on instance.
- **VM**: a `systemd` unit (the same process). **k8s**: a `Deployment` with
  `replicas >= 1`. Same image, same entrypoint — only the "keep one alive" knob
  differs per platform.

`RUN_DISPATCHER_ENABLED=false` lets you split a dedicated worker deployment from
request-serving instances later (run the dispatcher only on the worker pool)
without code changes.

**Point the platform's health check at `GET /health`.** The dispatcher, reaper
and scanner publish liveness through `app/background.py`, and `/health` returns
**503** when one of them has stopped ticking. Without that, a dead loop leaves
an instance answering 200s while nothing executes runs ever again — so nothing
recycles it and the deployment looks healthy while being entirely broken. An
instance with `RUN_DISPATCHER_ENABLED=false` registers no loops and is simply
healthy; request-only instances are a supported deployment, not a degraded one.

A raising tick is logged and retried with exponential backoff (capped at 60s)
rather than ending its loop, so a Postgres failover or a Redis blip costs a
retry instead of the loop.

Rollout from the Redis-records version: no data migration — the old Redis
record keys were 1h-TTL ephemeral and simply expire; in-flight runs at deploy
time are reaped on the next boot, same as any deploy.
