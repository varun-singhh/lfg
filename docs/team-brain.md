# LFG Hive: a shared team brain for reviews

Status: design (not built). Owner: Varun Singh. Last updated 2026-11-02.

## 1. The problem

Two people run `/lfg:review-coach` on the same pull request and get different findings. The skill is the same; what
differs is everything around it:

| What a review reads today | Where it lives today | Why it differs between people |
|---|---|---|
| dev-graph (Decisions, Principles, Invariants, Components…) | Omnigraph on each laptop, `~/.lfg/omnigraph/dev-graph/` | Each person's graph grew from their own sessions |
| second-brain notes | Omnigraph on each laptop, `~/.lfg/omnigraph/second-brain/` | Personal |
| Knowledge added in the dashboard | `~/.lfg/repos/<repo-id>/knowledge/*.md` | Personal |
| Accept / reject feedback on findings | `~/.lfg/feedback/<run>.json` | Personal |
| Code graph (code-review-graph) | `~/.lfg/graphs/<repo-id>/crg/graph.db` (SQLite) | Built from whatever checkout and commit each person has |
| Earlier reviews of this PR | `~/.lfg/reviews/<repo-id>/pr-<n>/` (`draft.json`, `chat.jsonl`, `triage.json`, `meta.json`) | Each review starts from zero; nobody else sees them |
| Model | `~/.lfg/config.json` → `models.expert-review` | People can pick different models |
| Claude itself | – | Two runs with identical input still differ |

A shared brain fixes the first six rows. The last row can't be fixed, so the design stops asking each run to find
everything from scratch: every review starts from the findings already recorded for that PR, re-checks them, and
adds only what's new.

## 2. Goals and non-goals

**Goals**

1. Anyone reviewing a PR, with their own agent and skills, starts from the same context: the team brain, the
   feature it belongs to, and everything already learned on that PR (findings, decisions, discussions).
2. The review a person sees for a PR is nearly the same for everyone, every time.
3. Learnings flow up: from a PR to its feature when it merges, and from features to the team brain once confirmed.
4. LFG keeps working without the Hive (offline, or teams that don't turn it on), exactly as it does today.

**Non-goals**

- Replacing GitHub. GitHub stays the place where code, PRs and posted comments live.
- Sharing personal notes. second-brain and drafts stay on the laptop unless a review run shares its results.
- Making Claude deterministic. The design makes the *result shown to people* stable instead.

## 3. The four layers

| Layer | Holds | System of record | Written by | Changes |
|---|---|---|---|---|
| **1. Team brain** (one per repo) | Principles, Invariants, Components, conventions, confirmed Learnings, team-level Decisions | Hosted Omnigraph `dev-graph` | Promotion jobs and people (maintainers) | Slowly, with review |
| **2. Feature brain** (one per feature) | The feature's goal, its parts and owners, the contracts between parts, feature-level Decisions, open questions | Hosted Omnigraph `dev-graph` (an `Epic` and its subgraph) | Every PR in the feature, on open, review and merge | Continuously while the feature is built |
| **3. PR brain** (one per pull request) | The finding ledger (every finding and its history), PR-level Decisions, notes for the AI, review runs, GitHub comment triage | Hive Postgres (Cloud SQL) | Every review run and every person on the PR | On every run, decision and comment |
| **4. Personal** (each laptop) | Drafts, chats, second-brain notes | `~/.lfg/` (as today) | You | Shared only through a run's results |

A review always loads **1 + 2 + 3**, pinned to a version (section 9).

```mermaid
flowchart TB
  T["1 · Team brain<br/>Principles · Invariants · Components · Learnings · team Decisions"]
  F["2 · Feature brain (Epic, e.g. Linear ATO-4301)<br/>parts and owners · contracts · feature Decisions"]
  A["3 · PR brain #1810 (part 1)<br/>findings · decisions · notes · runs"]
  B["3 · PR brain #1811 (part 2)<br/>findings · decisions · notes · runs"]
  T --> F --> A & B
  A -. "on merge: decisions and contracts" .-> F
  B -. "on merge" .-> F
  F -. "confirmed across PRs: promoted" .-> T
```

Why two stores: the team and feature brains are a graph that changes slowly and is read by relationship ("which
decisions apply to this component?"). dev-graph already models exactly this (Epic, Issue, PR, Decision, Learning,
Principle, Invariant, Component, Actor, with `createdBy` provenance on every node) and every LFG skill already reads
it through MCP. The PR brain changes on every run, needs full history (who said what, when, on which commit) and
transactional merging of concurrent runs. Omnigraph keeps last-touched provenance only ("full per-field history is
intentionally not retained"), so the ledger lives in Postgres as an event log.

## 4. Components

```mermaid
flowchart LR
  subgraph Laptop["Engineer's Mac: LFG (today's install, plus the Hive client)"]
    SK["/lfg:review-coach (PR mode, triage mode)<br/>/lfg:fix, Studio sessions"] --> MCP["team-brain MCP<br/>(lfg hive mcp)"]
    UI["Dashboard: Reviews, Brain page"] --> HC
    PRV["prreview.py / prdiff.py / conflicts.py"] --> HC["hive.py client<br/>auth · bundle cache · outbox"]
    MCP --> HC
    HC --- LC[("~/.lfg/hive/<br/>cache · outbox · state")]
    CRG[("~/.lfg/graphs/&lt;repo&gt;/crg")] --- HC
  end
  subgraph GCP["GCP project: lfg-hive"]
    API["hive-api<br/>Cloud Run · FastAPI"]
    WK["hive-worker<br/>Cloud Run jobs"]
    PG[("Cloud SQL Postgres 16<br/>+ pgvector · ledger")]
    OG[("Omnigraph dev-graph<br/>Compute Engine VM + persistent disk")]
    GCS[("GCS bucket<br/>code graphs · snapshots · run records")]
    PS{{"Pub/Sub"}}
    SCH["Cloud Scheduler"]
    VX["Vertex AI / Gemini embeddings"]
    SM["Secret Manager"]
    API --> PG & OG & GCS
    API --> PS --> WK --> PG & OG & GCS & VX
    SCH --> WK
  end
  CI["CI (GitHub Actions or Cloud Build)<br/>code graph per commit"] -->|upload| GCS
  GHA["GitHub App<br/>webhooks · repo permissions"] --> API
  HC -->|"HTTPS + Google ID token (IAP)"| API
```

- **Clients talk only to `hive-api`.** Omnigraph and Postgres are private; the API checks identity and repo access
  once, then reads or writes both stores. The MCP server on the laptop calls the API, so skills never hold database or
  graph credentials.
- **Local-first.** The client caches the last bundle per PR and the last brain snapshot per repo, and queues writes in
  an outbox when offline.

## 5. Where everything is stored, and in what format

### 5.1 Hive Postgres (Cloud SQL): the PR brain and team settings

```sql
-- people and repos
actors(id text pk,            -- "act-varun" (same slug as dev-graph Actor)
       github_login text unique, google_email text unique, created_at timestamptz)
repos(id text pk,             -- "github.com/atomus3d/external-api"
      default_branch text, settings jsonb, created_at timestamptz)

-- pull requests and features
prs(repo text, number int, title text, author text, head_sha text, base_ref text, base_sha text,
    state text,               -- open | merged | closed
    epic text,                -- dev-graph Epic slug, or null
    linear_key text,          -- "ATO-4301"
    stack jsonb,              -- [{number, head, base}] bottom first
    updated_at timestamptz, primary key (repo, number))

-- review runs: one row per AI pass (self-review, review, triage, fix, conflict explain)
runs(id text pk,              -- ULID "run_01JC…"
     repo text, pr int, kind text,             -- self_review | review | triage | fix
     actor text, head_sha text, base_sha text,
     pins jsonb,              -- {"brain": "snap_…", "code_graph": "<sha>", "lfg": "0.4.0",
                              --  "skill": "review-coach@0.4.0", "model": "claude-opus-5-5"}
     status text, started_at timestamptz, ended_at timestamptz, cost_usd numeric,
     result_uri text)         -- gs://…/runs/<id>.json (the full structured result)

-- the finding ledger: current state (projection) + every change (events)
findings(id text pk,          -- ULID "fnd_01JC…"
         repo text, pr int, fp text,           -- fingerprint, see 6.2
         category text, rule text, severity text,
         path text, symbol text, start_line int, end_line int, side text,
         title text, body text, fix text,
         status text,          -- open | confirmed | fixed | dismissed | outdated | disputed
         source text,          -- ai | human | github:<login>
         first_run text, last_seen_sha text, confirmations int, updated_at timestamptz,
         github jsonb,         -- {"comment_id": 123, "thread_id": "PRRT_…"} once posted or imported
         embedding vector(768),
         unique (repo, pr, fp))
finding_events(id text pk, finding_id text, run_id text, actor text, sha text,
               type text,      -- created | seen | confirmed | fixed | dismissed | reopened
                               -- | edited | noted | posted | outdated | disputed
               data jsonb,     -- reason, note text, evidence, previous values
               at timestamptz)

-- decisions made on a PR (questions settled, won't-fix reasons, chat conclusions, contracts)
decisions(id text pk,         -- ULID "dec_01JC…"
          repo text, pr int, epic text,
          scope text,          -- pr | feature | team (proposed scope)
          kind text,           -- decision | contract | convention | suppression
          statement text, rationale text,
          applies_to jsonb,    -- {"paths": [], "symbols": [], "components": []}
          source jsonb,        -- {"type": "question|chat|triage|manual", "ref": "q3 | fnd_… | run_…"}
          actor text, status text,          -- proposed | accepted | superseded | rejected
          supersedes text, graph_ref text,  -- dev-graph Decision slug once promoted
          created_at timestamptz)

-- your notes for the AI on a finding ("Note for the AI"), and the author's intent for the PR
notes(id text pk, repo text, pr int, finding_id text, actor text, text text, at timestamptz)

-- learnings waiting to go into the team brain
proposals(id text pk, repo text, kind text, statement text, evidence jsonb,
          support int, actors text[], status text, decided_by text, decided_at timestamptz)

-- team settings that make reviews comparable
team_settings(repo text pk, review_model text, min_lfg_version text, skill_version text,
              severity_floor text, delta_mode text, updated_by text, updated_at timestamptz)
```

- The ledger is **append-only**: `finding_events` is the history; `findings` is rebuilt from it in the same transaction.
- IDs are ULIDs (sortable, created on the client, so offline writes can be replayed without duplicates).

### 5.2 Hosted Omnigraph `dev-graph`: the team and feature brains

The existing dev-graph schema already has what's needed: `Epic`, `Issue`, `PR`, `Decision`, `Learning`, `Principle`,
`Invariant`, `Component`, `Actor`, `Comment`. How the layers map onto it:

| Concept | dev-graph |
|---|---|
| Feature | `Epic` (with `legacyRef` = the Linear epic, e.g. `ATO-4301`) |
| A part of the feature | `Issue` (the Linear ticket), owned by an `Actor`, implemented by a `PR` (`IssueImplementedBy`) |
| Feature-level decision or contract | `Decision` linked to the `Epic` and the `Component`s it applies to |
| Team rule | `Principle` / `Invariant` (as today) |
| Confirmed learning | `Learning` |

Schema additions (one migration, applied while `main` is the only live branch, as Omnigraph requires):

- `Decision.scope` (`pr | feature | team`), `Decision.kind` (`decision | contract | convention | suppression`),
  `Decision.hiveRef` (the Postgres `dec_…` id it came from).
- Edges `DecisionMadeInPr: Decision -> PR`, `DecisionAppliesToEpic: Decision -> Epic`,
  `LearningFromPr: Learning -> PR`.
- `Learning.support` (how many PRs or people confirmed it).

second-brain stays personal. Only promoted learnings reach the shared graph.

### 5.3 GCS bucket `gs://lfg-hive-<org>/`

```
code-graphs/<repo-id>/<commit-sha>/graph.db.zst      # code-review-graph SQLite, zstd
code-graphs/<repo-id>/<commit-sha>/manifest.json     # {"sha", "tool": "code-review-graph@x.y", "built_at",
                                                     #  "bytes", "sha256"}
snapshots/<repo-id>/<snapshot-id>.jsonl.zst          # export of the repo's team + feature subgraph
snapshots/<repo-id>/latest.json                      # {"id": "snap_…", "created_at", "nodes", "edges"}
runs/<run-id>.json                                   # a run's full structured result (section 6.3)
```

Lifecycle rules: code graphs older than 30 days are deleted unless they belong to `main`'s latest commit or an open
PR's head; run records are kept for a year.

### 5.4 On each laptop

Everything LFG keeps today stays where it is. New:

```
~/.lfg/config.json → "hive": {"enabled": true, "url": "https://hive.<org>.dev",
                              "repos": {"external-api-77cd5c02": "github.com/atomus3d/external-api"}}
~/.lfg/hive/state.json                       # per repo: last snapshot, last sync, pinned snapshot
~/.lfg/hive/cache/<repo-id>/snapshot-<id>.jsonl   # the team + feature brain, for offline reads
~/.lfg/hive/cache/<repo-id>/pr-<n>.json      # the last PR bundle (section 6.1)
~/.lfg/hive/outbox/<ulid>.json               # writes waiting to be sent (offline, or the API was down)
~/.lfg/reviews/<repo-id>/pr-<n>/hive.json    # map: local draft comment ids ↔ Hive finding ids
macOS Keychain, service "lfg-hive"           # the refresh token; never in a file
```

## 6. Data formats

### 6.1 The PR bundle (what a review loads)

`GET /v1/repos/{repo}/prs/{n}/bundle?sha=<head>` returns one document. The MCP tool `get_pr_brain` and
`prreview.py` both use it.

```json
{
  "pr": {"repo": "github.com/atomus3d/external-api", "number": 1811, "head_sha": "9c63e3e", "base_sha": "81b8960",
         "title": "Devices onboarding UI", "author": "bob", "linear_key": "ATO-4302",
         "stack": [{"number": 1810, "head": "alice/sync-api", "base": "main"}]},
  "pins": {"brain": "snap_01JC…", "code_graph": "9c63e3e", "model": "claude-opus-5-5", "skill": "review-coach@0.4.0"},
  "feature": {
    "epic": "epc-devices-onboarding", "linear_key": "ATO-4301", "goal": "Onboard devices from the portal",
    "parts": [{"issue": "ATO-4302", "pr": 1810, "owner": "alice", "state": "merged", "summary": "Data sync API"},
              {"issue": "ATO-4303", "pr": 1811, "owner": "bob", "state": "open", "summary": "Onboarding UI"}],
    "contracts": [{"id": "dec_01JB…", "statement": "GET /devices returns {cursor, items}; 404 means not enrolled",
                   "from_pr": 1810, "by": "alice"}],
    "decisions": [{"id": "dec_01JB…", "statement": "Pagination is cursor-based", "from_pr": 1810}]
  },
  "findings": [
    {"id": "fnd_01JC…", "fp": "sha256:4be1…", "status": "open", "severity": "major", "category": "correctness",
     "rule": "unhandled-error-path", "path": "src/onboarding/list.tsx", "symbol": "DeviceList.load",
     "lines": [42, 48], "title": "404 from /devices is shown as an error", "first_seen": {"run": "run_…", "by": "bob"},
     "confirmations": 2, "notes": [{"by": "bob", "text": "Treat 404 as 'not enrolled', per the contract"}]},
    {"id": "fnd_01JD…", "status": "dismissed", "title": "Missing loading spinner",
     "dismissal": {"by": "bob", "reason": "The design system's Table shows one", "decision": "dec_01JD…"}}
  ],
  "decisions": [{"id": "dec_01JD…", "kind": "suppression", "statement": "Loading states come from the design system"}],
  "team_rules": [{"ref": "prn-api-errors", "kind": "Principle", "statement": "Never surface raw HTTP errors to users",
                  "why_relevant": "touches src/onboarding/*"}],
  "github_threads": [{"finding": "fnd_01JE…", "author": "carol", "status": "open"}]
}
```

### 6.2 Fingerprints: recognising "the same finding"

A finding's identity must survive rewording, line shifts and new commits.

```
fp = sha256( repo | category | rule | path | symbol | anchor )
  rule    one id from a fixed list (e.g. unhandled-error-path, sql-injection, n-plus-one, missing-test,
          naming, dead-code …), shipped with the review skill and versioned with it
  symbol  the enclosing function or class from the code graph (DeviceList.load), so line moves don't matter
  anchor  the flagged lines with whitespace, comments and literals normalised, then hashed
```

Matching, in order:

1. **The AI names it.** The bundle lists known findings with their ids, and the review must give each one a verdict
   by id. Most matches happen here.
2. **Exact fingerprint.** A "new" finding whose `fp` equals a known one is merged into it.
3. **Near match.** Same `path` + `symbol` + `rule`, and either the anchor overlaps by 80% or more, or the title
   embeddings are 0.9 or more alike: merged, and the event says it was matched this way.
4. Otherwise it's new.

### 6.3 A run's result (what a review sends back)

The review skill's PR-mode output changes from today's `draft.json` keys (`comments`, `questions`, `ratings`) to this.
LFG keeps writing `draft.json` locally from it, so the dashboard keeps working offline.

```json
{
  "run": "run_01JC…", "pins": {"brain": "snap_01JC…", "code_graph": "9c63e3e", "model": "claude-opus-5-5"},
  "verdicts": [
    {"finding": "fnd_01JC…", "verdict": "still_present", "evidence": "list.tsx:44 still calls showError(e)"},
    {"finding": "fnd_01JB…", "verdict": "fixed", "evidence": "commit 9c63e3e handles 404 in load()"},
    {"finding": "fnd_01JD…", "verdict": "respect_dismissal"}
  ],
  "new": [
    {"category": "tests", "rule": "missing-test", "severity": "minor", "path": "src/onboarding/list.tsx",
     "symbol": "DeviceList.load", "lines": [42, 48], "title": "No test for the not-enrolled case",
     "body": "…", "fix": "…", "evidence": [{"kind": "decision", "ref": "dec_01JB…"}]}
  ],
  "decisions": [
    {"kind": "decision", "scope": "pr", "statement": "Retry the list call 3 times, then show the empty state",
     "source": {"type": "chat", "ref": "run_01JC…"}}
  ],
  "questions": [{"id": "q1", "ask": "Should 'not enrolled' devices be listed at all?", "about": ["fnd_01JC…"]}],
  "ratings": [{"area": "Correctness", "ai": 3, "why": "…"}],
  "summary": "One open major, two fixed, one new minor."
}
```

Allowed verdicts: `still_present`, `fixed`, `not_applicable` (needs a reason), `respect_dismissal`, `reopen` (needs a
reason and new evidence: the code under a dismissal changed). A run that leaves a known open finding without a verdict
is rejected by the API and the skill is asked again.

### 6.4 Events from people

| Action in LFG | Hive call | Recorded as |
|---|---|---|
| Fix / Won't fix on a comment (triage) | `POST /v1/findings/{id}/events` | `confirmed` or `dismissed` + reason; a `suppression` decision for won't-fix |
| Note for the AI | `POST /v1/findings/{id}/events` | `noted`, plus a `notes` row |
| Settle a question (Settle with my answer) | `POST /v1/decisions` | `decision`, `source.type = question` |
| Accept / reject a finding (`lfg feedback add`) | `POST /v1/findings/{id}/events` | `confirmed` / `dismissed` |
| Post the review to GitHub | `POST /v1/findings/{id}/events` | `posted` with the GitHub comment id |
| Remove one of your comments | `POST /v1/findings/{id}/events` | `dismissed` (by you, reason "removed") |

## 7. How it flows

### 7.1 The author reviews their own PR, two or three times

```mermaid
sequenceDiagram
  participant Bob as Bob (author)
  participant LFG as LFG on Bob's Mac
  participant Hive as hive-api
  Bob->>LFG: Review my PR (#1811)
  LFG->>Hive: GET bundle(1811, head)
  Hive-->>LFG: team rules + feature (part 1's contract) + PR ledger (empty)
  LFG->>LFG: review-coach (delta mode) with the bundle
  LFG->>Hive: POST run result (8 new findings)
  Bob->>LFG: fixes 5, dismisses 2 (reasons), settles a question
  LFG->>Hive: events + decisions
  Bob->>LFG: Review again (new commit)
  LFG->>Hive: GET bundle (8 known: 5 to re-check, 2 dismissed, 1 open)
  LFG->>Hive: POST run result (verdicts: 5 fixed, 2 respected, 1 still present; 2 new)
```

### 7.2 Someone else reviews the same PR

Carol is asked to review #1811. Her LFG loads the same bundle, so her agent knows Bob's 10 findings and their
statuses, Bob's decisions and dismissals, Alice's contract from part 1, and the team rules. It runs in delta mode:
verdicts on every known finding, then new ones only. Carol can disagree with a dismissal: `reopen` with a reason,
which is recorded against Bob's decision and shown to both.

Her findings that match Bob's raise their `confirmations`; a finding confirmed by two independent runs or accepted
by a person becomes `confirmed`.

### 7.3 Comments from GitHub

When LFG reads a PR's GitHub threads (comment triage), each thread is imported as a finding with
`source = github:<login>` and its `github.thread_id`, so CodeRabbit's, Devin's and people's comments are part of
the same ledger. Fix / Won't fix and the reply become events, and the next reviewer's agent sees them.

### 7.4 A PR merges: learnings move up

The GitHub App's `pull_request.closed` webhook (merged) puts an event on Pub/Sub. The worker then:

1. Copies the PR's accepted `feature`-scope decisions and contracts into dev-graph as `Decision` nodes linked to the
   Epic (`DecisionAppliesToEpic`, `DecisionMadeInPr`), with the original author as `createdBy`.
2. Marks the PR's `pr`-scope decisions as closed (kept for history).
3. Turns `team`-scope candidates and repeated suppressions into `proposals`.
4. Nightly, promotes a proposal to a dev-graph `Learning` (or a `Principle` draft) once it has support from 3 or more
   PRs or 2 or more different people, or a maintainer approves it on the dashboard's Brain page. Proposals that
   contradict an existing rule are held for a person to decide. Unconfirmed proposals expire after 90 days.
5. Exports a new snapshot of the repo's team + feature subgraph to GCS.

### 7.5 Linking a PR to its feature

In order: the Linear ticket in the branch name (LFG already reads it for Todos) → its Linear project/epic → the
dev-graph `Epic` with that `legacyRef`; else the PR stack's bottom PR's feature; else a `feature:<slug>` label; else
the author picks it on the dashboard. Stored in `prs.epic`.

### 7.6 Offline and failures

- Reads fall back to the last cached bundle and snapshot; the review records `"pins": {"brain": "cached:snap_…"}`.
- Writes go to `~/.lfg/hive/outbox/` and are replayed in order on the next `lfg hive sync` (or automatically by the
  dashboard). Every write carries its ULID and the run id, so replays are safe (the API ignores duplicates).
- Two runs at once: both are applied; a human dismissal beats an AI verdict; a `fixed` verdict on a newer commit beats
  `still_present` on an older one; true conflicts mark the finding `disputed` and show both.

## 8. How it plugs into today's LFG

| Part of LFG | Change |
|---|---|
| **New `lfgcore/hive.py`** | Client: login (Google device flow, token in Keychain), `bundle()`, `send_run()`, `event()`, outbox, snapshot and code-graph download, fingerprints (6.2) |
| **New MCP server `team-brain`** (`lfg hive mcp`, added to `plugin/.mcp.json` next to dev-graph and second-brain) | Tools: `get_pr_brain(repo, pr)`, `relevant_rules(paths)`, `feature_context(epic)`, `record_decision(...)`, `propose_learning(...)`. Read-only for agents except the two record tools |
| **`prreview.py`** | `start` / `ask` / `triage`: fetch the bundle and put it in the prompt; `apply` / `_settle`: send the run result; `decide`, `add_comment`, `remove_comment`, `request_reviews`, posting: send events; keep `draft.json` / `triage.json` as the local view |
| **`skills/review-coach/SKILL.md`** | PR mode and triage mode: "load the PR brain first; give every known finding a verdict by id; respect dismissals unless the code under them changed; add new findings with `rule` and `symbol`; output the run result format (6.3)" |
| **`skills/fix`** | Reads notes and decisions for each finding from the bundle (today: from `triage.json`) |
| **`graphs.py`** (`lfg graphs ensure`) | Ask the Hive for the code graph of the PR's head commit before building locally |
| **`omnigraph.py`** | A remote mode: dev-graph reads go to the snapshot cache, so a laptop doesn't need its own team graph; the local dev-graph stays for personal work |
| **`cli.py`** | `lfg hive login | logout | status | sync | pin <snapshot> | unpin` |
| **`ui.py` / `app.js`** | Reviews: each finding shows *new · carried over · confirmed by N · fixed · dismissed (why, by whom)*, the feature panel (parts, owners, contracts), and the run's pins. A new **Brain** page: proposals to approve, conflicts, what each rule is based on. Settings → Hive: sign in, repos, status |
| **`settings.py` / config** | The `hive` section (5.4); team settings from the Hive override `models.expert-review` for that repo while signed in |
| **Guard** | The secret check that already runs on saves also runs before anything is sent; only excerpts (≤ 20 lines) of code leave the laptop |
| **CI** | A workflow step `lfg graphs build --sha $GITHUB_SHA && lfg hive upload-graph` on merges to main and on PR open/update |

With `hive.enabled = false` (the default), none of these calls happen and LFG behaves exactly as today.

## 9. Why everyone gets nearly the same review

1. **Same inputs.** Every run records its pins: brain snapshot, code graph commit, LFG and skill version, model. The
   team setting fixes the model per repo. (As far as we know, `claude -p` doesn't take a temperature, so pinning the
   inputs is the lever.)
2. **The ledger is the baseline.** A run can only propose changes to it (verdicts on known findings, new findings,
   decisions), and must give every open finding a verdict.
3. **Stable identity.** Fingerprints and the id-based verdicts make reworded duplicates collapse into one finding.
4. **The report comes from the ledger.** What a person reads is rendered from the ledger at the PR's head: open and
   confirmed findings sorted by severity, then category, path and line, then id. The AI's prose summary is shown
   separately and labelled as such.
5. **Agreement is visible.** "Confirmed by 3", "found once", "disputed" tell the reader how much to trust each line.
6. **Measured.** An evaluation job replays a fixed set of past PRs from several machines and reports how much their
   findings overlap (target: 90% or more of confirmed findings in common), the share of findings later fixed vs
   dismissed, and the cost per review.

## 10. Security and privacy

- **Who can sign in:** Google Workspace accounts of the org only, through IAP in front of `hive-api`. The CLI uses
  the OAuth device flow; the refresh token is kept in the macOS Keychain. CI uses Workload Identity Federation (no keys).
- **Who can see a repo's data:** on first sign-in the user also links GitHub (GitHub App user authorisation). The API
  checks the user's permission on each repo through the GitHub App, caches it for 15 minutes, and refuses access to
  repos they can't read.
- **What leaves the laptop:** findings, decisions, notes, short code excerpts (≤ 20 lines, after the secret check),
  fingerprints and run summaries. Not sent: whole files, raw chat transcripts (only the decisions extracted from them),
  second-brain, Studio sessions. Teams can turn excerpts off; findings then carry only path, symbol and fingerprint.
- **At rest:** Cloud SQL, the VM disk and GCS are encrypted with a customer-managed key (Cloud KMS). Optional VPC
  Service Controls around the project.
- **Audit:** every write records the actor, run and commit; Cloud Audit Logs cover admin access.
- **Retention:** PR ledgers for closed PRs kept 2 years, run records 1 year, code graphs 30 days (5.3). Deleting a
  repo from the Hive deletes all of its rows, graph nodes and objects.

## 11. GCP deployment

| Piece | GCP service | Notes |
|---|---|---|
| `hive-api` | Cloud Run (container from Artifact Registry) | FastAPI; scales to zero; IAP enabled; private egress to the VPC |
| `hive-worker` | Cloud Run jobs | Promotion, decay, snapshot export, embeddings, evaluation; triggered by Pub/Sub and Cloud Scheduler |
| Ledger | Cloud SQL for PostgreSQL 16 + pgvector | Private IP; automatic backups and point-in-time recovery; failover replica in production |
| Team + feature brain | Omnigraph server (its Docker image) on a Compute Engine VM, Container-Optimized OS | Omnigraph is filesystem-backed, so it needs a persistent disk (Cloud Run's storage isn't suited to it); internal IP only; daily disk snapshots; writer and reader tokens in Secret Manager |
| Objects | Cloud Storage | Code graphs, snapshots, run records; lifecycle rules (5.3) |
| Events | Pub/Sub | `pr-events`, `run-completed`, `promotions` |
| Schedules | Cloud Scheduler | Nightly promotion and snapshot export; weekly evaluation |
| Embeddings | Vertex AI (Gemini embeddings) | Omnigraph already supports a Gemini embedding provider |
| Secrets | Secret Manager | GitHub App key, webhook secret, Omnigraph tokens |
| GitHub | GitHub App | Webhooks (PR opened, synchronize, closed, review, review comment) and permission checks |
| Build and deploy | Cloud Build or GitHub Actions + Terraform | `infra/hive/` in the LFG repo; `dev` and `prod` projects |
| Observability | Cloud Logging, Monitoring, Error Reporting | Alerts on API errors, outbox backlog, failed promotions |

Rough monthly cost (list prices, us-central1; verify with the GCP pricing calculator):

| | Pilot (≈10 engineers) | Production (20–50 engineers) |
|---|---|---|
| Cloud SQL | ~$50 (no failover) | ~$200 (with failover) |
| Omnigraph VM + disk + snapshots | ~$15–20 (e2-small) | ~$35–50 (e2-medium) |
| Cloud Run, Pub/Sub, Scheduler, Secrets, logs | ~$5 | ~$20–40 |
| GCS storage and downloads | ~$5–15 | ~$25–65 |
| CI code graph builds | $0–20 | $40–80 (or $0 on existing GitHub Actions minutes) |
| Embeddings | < $5 | < $10 |
| **Total** | **~$80–115** | **~$320–445** |

The larger cost stays the Claude tokens for reviews; delta mode should lower it, since a run re-checks known findings
instead of re-reviewing everything.

## 12. Moving from today

1. **Backfill.** `lfg hive import` reads each person's `~/.lfg/reviews/*/pr-*/` (draft comments, settled questions,
   triage decisions and notes) and `~/.lfg/feedback/`, for open PRs only, and sends them as runs and events attributed
   to that person. Duplicates collapse through fingerprints.
2. **Seed the team brain.** Export each person's local dev-graph; Principles, Invariants and Decisions become
   `proposals` (not live rules), so the team approves what becomes shared. Components come from the code graph.
3. **Turn it on per repo.** `lfg hive login`, then enable repos in Settings → Hive. People not signed in keep working
   locally.

## 13. Rollout

| Phase | What ships | Outcome |
|---|---|---|
| **1. PR brain** (2–3 weeks) | Hive API + Postgres, fingerprints, delta mode in review-coach, events from the Reviews page, outbox, dashboard statuses | Everyone on a PR sees the same findings and decisions |
| **2. Feature brain** (2 weeks) | Hosted dev-graph, PR ↔ Epic linking, contracts and feature decisions, merge-time promotion to the feature | Part 2's review knows part 1's decisions |
| **3. Team brain** (2 weeks) | Proposals, nightly promotion, Brain page, snapshots and pins, team settings | Learnings from many PRs reach every review |
| **4. Code graphs from CI + evaluation** (1–2 weeks) | CI upload, `graphs ensure` from the Hive, the replay evaluation | Identical code context; measured agreement |

A no-infrastructure start is possible: keep the ledger and decisions as files in each repo (`.lfg/brain/`, reviewed
through PRs like code). The review-side changes (delta mode, the run result format, fingerprints) are the same, so
moving to the Hive later doesn't change the skills.

## 14. Risks and open questions

- **Omnigraph as a shared server:** it's built for this (roles, bearer tokens, branches), but it holds a single writer
  lock and schema changes need `main` as the only live branch. Writes go through `hive-api` and the worker, which
  serialise them; PR-level data stays in Postgres, so graph branches aren't needed per PR.
- **Omnigraph storage on GCP:** filesystem-backed today, hence the VM. If it gains an object-store backend (GCS), it
  could move to Cloud Run.
- **Fingerprint quality:** depends on the rule list and the code graph's symbols; measure merge accuracy in phase 1.
- **Disagreement between people:** the design records it (`disputed`) rather than resolving it; teams may want an
  owner per area to settle disputes.
- **Privacy approval:** code excerpts leave laptops; confirm with security before phase 1, or start with excerpts off.
- **Model drift:** a new model version changes results; pin it per repo and re-run the evaluation before switching.
