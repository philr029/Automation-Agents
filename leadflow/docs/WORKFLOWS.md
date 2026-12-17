# Workflows

A workflow is one trigger and a set of steps joined into a graph. It is data: a validated JSON
definition with no code, no expressions that are evaluated, and no loops.

## Life cycle

| Environment | What it is | How it can run |
| --- | --- | --- |
| Draft | The canvas as last saved | Simulation or dry run only |
| Testing | A published, numbered, immutable version | Simulation or dry run only |
| Production | The version triggers use | Live, dry run or simulation |

*Publish* copies the draft into a new version and points testing at it. *Promote* points
production at the testing version. *Roll back* points production at any earlier version.
*Copy to draft* brings an old version back for editing. Versions are never edited or deleted. A
draft with validation errors cannot be published.

## Run modes

| Mode | External reads | Side effects |
| --- | --- | --- |
| Simulation | None. Steps that call out return stand-in results (or the mock you supply) | None |
| Dry run | Real | None: proposals, emails and API calls are described, not made |
| Live | Real | Proposals go to the Review Queue; notifications and API calls are made |

A run stores a snapshot of the definition it started with, so publishing or rolling back never
changes a run in flight.

## Triggers

| Trigger | Starts a production run when | Idempotency |
| --- | --- | --- |
| Manual | Someone presses *Start run* (live needs an administrator) | One key per press |
| Schedule | The daily or weekly time passes (UTC); checked by the background tick | One run per workflow per time slot |
| Webhook | A signed `POST /api/workflows/hooks/{key}` arrives | `X-LeadFlow-Delivery` id; replays are acknowledged, not re-run |
| Lead received | A new enquiry is ingested from any source (optional source filter) | One run per workflow per enquiry |
| Email lead received | A new enquiry arrives through a mailbox source | One run per workflow per enquiry |

Webhook requests must carry `X-LeadFlow-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of
"<t>.<raw body>">` (the same scheme as the suite's other inbound webhooks; the timestamp must be
within five minutes) using the workflow's signing secret (24+ characters, stored encrypted, never displayed). Without a stored
secret every request is rejected. The route is rate-limited.

## Steps

| Category | Steps |
| --- | --- |
| Lead | Extract lead details, classify, validate data, detect duplicates, qualify and score, assign |
| Logic | Condition (true / false), human approval (approved / rejected), set values |
| CRM | Create Dynamics lead, create Dynamics task — both **propose** to the Review Queue (created / rejected) |
| Communication | Send notification (to the recipients set on the step, or the report recipients) |
| Integration | Call REST API or outbound webhook, call MCP tool |
| AI agent | Run agent |

Conditions compare a value path with an operator and a literal, for example
`steps.qualify.score` *is at least* `60`. Text fields accept `{{path}}` placeholders such as
`{{enquiry.contactName}}` or `{{steps.dedupe.count}}`. Placeholders are substituted as text only.

## Reliability

- Each step runs at most once per run. Steps that call other systems retry on outages and
  throttling with a delay that doubles each time (defaults: REST / MCP 3 attempts from 30 s,
  agent 2 attempts, notification 3 attempts from 60 s; configurable per step, up to 8 attempts).
- When retries run out the run is **dead-lettered**: it keeps its data and appears on Automation
  health until an administrator retries it from the failed step or cancels it.
- A failed or dead-lettered **live production** run sends one failure notification to the
  configured report recipients.
- Runs are advanced by the database job queue, so they continue after restarts. If the process
  stops mid-step, that step is executed again on recovery. Dynamics proposals, approvals and
  notifications are keyed so a repeat cannot duplicate them; a plain REST call could be sent twice,
  so target APIs should be idempotent.
- The emergency stop blocks new live runs, cancels running ones and stops trigger dispatch.

## Dynamics safety

Workflow CRM steps create rows in the existing Review Queue. The only code that writes to Dynamics
is still `executeAction`, behind the emergency stop, the in-app switch, the
`DYNAMICS_WRITE_ENABLED` environment gate and a recorded approval. A run waits at a CRM step until
the reviewer decides; rejection follows the step's *rejected* branch. Workflows cannot merge,
update or delete Dynamics records.

## Describing a workflow

*New workflow from a description* and *Describe it instead* turn plain English into a draft.
The built-in generator uses keyword rules and sends nothing anywhere. If you choose an AI model,
only your description and the step catalogue are sent; the reply must pass the same validation as
a hand-built draft or it is discarded in favour of the built-in result. Either way the output is a
draft for you to check.

## Templates

New lead intake and qualification · Email lead capture · Missing follow-up task ·
Daily automation health check · Webhook to REST API (needs a REST integration first).
