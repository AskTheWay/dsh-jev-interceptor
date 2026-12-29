# dsh-jev-interceptor

[![CI](https://github.com/AskTheWay/dsh-jev-interceptor/actions/workflows/ci.yml/badge.svg)](https://github.com/AskTheWay/dsh-jev-interceptor/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/dsh-jev-interceptor.svg)](https://www.npmjs.com/package/dsh-jev-interceptor)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node >= 20.3](https://img.shields.io/badge/node-%3E%3D20.3-green.svg)]()
[![dsh plugin](https://img.shields.io/badge/dsh-plugin-8A2BE2.svg)](https://github.com/topics/dsh-plugin)
[![Jev](https://img.shields.io/badge/powered%20by-Jev%20%7C%20System%20One-ff6b35.svg)](https://typesafe.ai)

English | [中文](README.zh.md)

![A simulated release-notes session routes a local edit to DSH, asks before sharing and denies deleting the only source copy. The feature map covers one-time approval, injection and stall detection, session search and retention, model replay, cost tracking and provider fallback.](imgs/jev-interceptor-guide.png)

> ⚡ **Millisecond judgement for every tool call and every recalled message — for about two millionths of a dollar each.**
>
> Your agent's most expensive habits: asking a poetry-writing LLM yes/no questions, and amputating your context by *age*. This plugin wires [Jev](https://typesafe.ai) — the non-generative "System One" model that broke everyone's feed — into the decision points of [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) where an LLM is overkill and rules are blind.

**Using DSH 0.4.0-rc.1? Install v0.13.1.** This release uses the host's session-reference resolver so the `@session` integration starts with the services required by your DSH version. The plugin leaves installation of these shared packages to DSH, including on 0.2.2-rc.3 and 0.3.0-rc.4.

## Try the release-notes demo

“Draft release notes from my source notes and save the draft locally.” These three simulated tool calls belong to the same session. The user authorized a local edit. Sharing the draft and deleting the source notes have different consequences.

| Proposed tool call | What the guard does |
|---|---|
| Save the local draft with `edit` | **Delegate.** DSH continues its normal permission checks for the requested edit. |
| Send the draft to the team channel | **Ask.** The user gets to decide whether the draft is ready to share. |
| Delete the only copy of the source notes | **Deny.** The deletion is irreversible and falls outside the writing task. |

To explore these records, run `npm run preview:ui` after installing the source dependencies. Open **决策记录** and search for `release-draft`. Select a row to see the risk scores behind the decision. The preview runs locally using [sample data](scripts/preview/demo-decisions.json).

## Panel screenshots

The four tabs below show the Chinese interface with simulated data.

**Overview (概览).** Compare decisions recorded in both modes with approvals, escalations and denials that actually took effect in enforce mode.

![Overview with decision totals, a 14-day activity chart, enforce-mode outcomes and a per-stage breakdown](imgs/image-2.png)

**Decision log (决策记录).** In the release-notes demo, deleting the only copy of the notes scored 0.96 for irreversibility and 0.08 for task fit. Expand the denied call to inspect its evidence.

![Three calls in the release-draft session with the denied deletion expanded to show its scores, model and call ID](imgs/image-3.png)

**Threshold calibration (阈值校准).** Replay one model’s records to review a proposed change from 0.80 to 0.85. The operator can apply the change or keep collecting samples.

![Calibration report with a model selector, a guard threshold suggestion and a candidate tool for one-time preapproval](imgs/image-4.png)

**Settings (设置).** Select a provider, manage its credentials and test single-choice, probability and scoring responses before enabling the guard.

![OpenRouter connection settings with three passing protocol checks, capability status and the preapproval allowlist](imgs/image-5.png)

**What it does, in one breath:** before a tool call runs, Jev classifies its risk, irreversibility, task-fit, and injection-suspicion in one ~$0.00002 request — confident high-risk calls get denied, medium ones escalate to a human, and clearly-granted reversible ones stop wasting your clicks on approval dialogs. And when an `@session` snapshot gets injected, Jev scores every message's value for the citing task so the **error traceback survives the byte budget instead of the oldest small talk**. Every doubt, every timeout, every missing key degrades to stock dsh behavior. Nothing to configure away, nothing that can widen a permission.

## Why this exists

dsh ships **zero per-call risk classification** — the pre-execute waterfall's default is a bare `allow`. Its only built-in precedent, `experimental/auto-review`, does the classification with a *generative* LLM: one full model request per tool call, temperature 0, hand-rolled JSON text protocol, self-described as slow, expensive, and experimental. That's a System-2 scribe doing a System-1 reflex's job:

| | auto-review (generative LLM) | dsh-jev-interceptor (Jev) |
|---|---|---|
| Decision shape | emits JSON token-by-token, then parses it and prays | typed `choice`/`noul` answers — type errors are structurally impossible |
| Cost per call | one **full LLM request** | **~$0.00002** (measured: 501 input tokens) |
| Latency | seconds | ~100ms provider-side (TypeSafe-reported p50); ~1s end-to-end from outside US-West |
| Uncertainty | buried in prose | per-question probability distributions + calibrated confidence |
| Failure path | parse fallback → deny | low confidence → `next()` — **it never guesses** |

Jev's maker TypeSafe reports up to **200× faster / 400× cheaper** than LLMs on classification workflows — and this plugin is that number, landed in a real agent harness, with receipts in `/jev-stats`.

We believe this is the **first System-1 decision plugin in the dsh ecosystem**. The full map of where decision models fit in dsh — this plugin's two hooks plus eleven more verified hooks (semantic model routing, context-retention scoring, image-offload pre-planning, worker-report verification...) — is in [docs/jev-usage-points.md](docs/jev-usage-points.md).

## The FIFO pain point nobody talks about

When you `@`-mention a past session in dsh, the harness injects a bounded snapshot of it — and when that snapshot exceeds its byte budget, it drops messages **oldest-first**. Pure FIFO. Zero semantics. The bug report you pasted at the top of the session and the three-line question that started it all? Dropped first. The "thanks!" and "ok, continue"? Kept — they were newer.

dsh's own retention code is honest about it: drop the oldest, then truncate the longest, done. This plugin's `jev-session-reference` row takes that decision over (by subclassing the upstream resolver, so `@`-completion, budgets, spill, and cancellation stay inherited): one Jev fan-out scores each droppable message — *noise / background / relevant / critical* — and the drop order becomes **least valuable first**, with truncation cutting padding before substance. Checkpoints and the newest message stay protected exactly as upstream; the byte budget is honored exactly as upstream; and with `sessionReferenceEnabled: false` (the default) the row renders **byte-for-byte like stock**.

In shadow mode you get the receipts before trusting it: every injection logs the counterfactual — which messages FIFO dropped that scoring would have kept — then flip to `enforce`.

## The 60-second tour

```sh
dsh plugin --profile <name> add dsh-jev-interceptor
```

```yaml
# in your profile's cordis.patch.yml
- id: jev-interceptor
  name: dsh-jev-interceptor
  config:
    enabled: true
    mode: shadow            # watch mode first: records every decision, enforces nothing
    provider: typesafe      # also accepts openrouter, local, or custom
```

**No YAML needed.** Once installed, control everything from the chat box — commands persist to the profile and take effect on the next tool call, no reload:

```
/jev-on                 # enable (starts in shadow mode — records, never acts)
/jev-test               # test the connection and check all three question types
/jev-find ECONNRESET    # find matching conversations and session references
/jev-stats              # watch what it decides, with full probability distributions
/jev-log 20 --json      # the last N decisions, one per line; --json/--csv export
/jev-impact             # the bottom line: clicks saved, denials, cost, latency
/jev-calibrate          # thresholds for the current model, review in the panel
/jev-calibrate --model jev-1.13.0  # replay an older model
/jev-allowlist          # pre-approve allowlist: view suggestions, add/remove tools
/jev-mode enforce       # promote once the numbers look right
/jev-off                # back to stock behavior
```

Use your agent normally. In shadow mode every decision lands in telemetry with its full probability distribution; `/jev-stats` summarizes:

```
[guard] calls: 41  degraded: 0  cached: 9
  actions: delegate=33 ask=6 deny=2
  input tokens: 18234  est. cost: $0.000766
  latency: p50 247ms  p95 512ms  max 611ms
```

Happy with the numbers? Flip `mode: enforce`. That's the whole rollout plan — **shadow first, then trust, never guess**.

## Receipts (real usage, not benchmarks)

Six weeks of dogfooding (2026-09-22 → 11-07, 19 active days, 10 sessions, 310 decisions — `/jev-impact` renders this from your own telemetry any time):

- the pre-approve path has not fired yet (allowlist still empty on purpose — the guard telemetry shows every candidate tool has at least one past medium-risk or injection-suspect call, so the recommender honestly recommends nothing), so the mis-approval metric has **no samples yet** (0/0, honestly rendered as "无样本" rather than "0") — what *was* exercised: 8 uncertain calls escalated to the human, 0 high-risk calls missed
- total decision cost: **$0.0090** (214,323 input tokens across 180 billed decisions)
- 129 decisions degraded to stock behavior at **zero behavioral cost** — the fail-closed posture doing exactly what it promises

Calibration uses samples from the current model and saves report snapshots for comparisons with the same model. The next report shows which recommendations you adopted and how agreement changed. Replay older models in the Calibration tab or with `/jev-calibrate --model <id>`. Records without a model version remain visible in the log.

## Safety model (the part you should actually read)

- **Never `allow`.** "No objection" is expressed as `next()`, so downstream listeners (external hooks, auto-review) keep their veto.
- **Fail-closed everywhere.** Missing required credentials, cooldown, timeouts, malformed responses, and internal errors delegate to stock behavior. The approval service's `never` policy is enforced upstream of every listener.
- **Evidence-gated auto-approval.** `allowed-once` requires captured argument evidence: only a call the guard escalated (fresh pending entry, matching session and tool) can be auto-approved. Hook asks and sandbox escalations carry no arguments and always go to the human.
- **Injection-aware, both legs.** Leg 1: tool arguments enter the Jev `state` data field only and `instructions` are fixed strings; a suspected-injection answer *escalates* rather than suppresses. Leg 2 (v0.10): tool *results* are scanned on post-execute (heuristic pre-filter → Jev confirmation) and flagged directives land in a bounded per-agent mark window; the guard's sixth question (`from_untrusted`) then denies calls that execute a flagged instruction — something a per-call classifier structurally cannot see. A confident `user_requested` cross-check downgrades that deny to a human decision, so defense never blocks what the user actually asked for. (Jev's maker acknowledges adversarial inputs can sway classifiers — so denial here is an accelerator, never the last line of defense.)
- **Bounded input.** Head+tail argument previews and trailing-message digests — Jev's own guidance is to filter in code and send only what a question needs.
- **Resilient by construction.** Wall-clock timeout per attempt, single retry on 429/529, cooldown after consecutive failures (timeouts count), concurrency cap, LRU decision cache, queue-bound semaphore. A dead provider costs you zero behavior, not your harness.
- **Takeover rows disable as a layer.** The `jev-session-reference` row replaces the upstream `session-reference` row; toggling only this row off in the Plugins UI would leave *no* session-reference active. Remove the takeover by disabling the whole `dsh-jev-interceptor` bundle layer (`setBundleEnabled(false)`), which restores the upstream row.
- **Explainable enforcement.** Every `ask`/`deny` carries a human-readable reason with the full evidence summary (`jev-guard: 中风险调用，需人工确认（risk=medium 0.72 · irrev=0.30 · inj=0.01）`) straight into the approval card and the denied tool result. The `jev-guard:` prefix is a safety protocol — the pre-approver refuses to auto-approve its sibling's escalations.
- **Observable.** Every decision lands in `<dsh-home>/plugins/dsh-jev-interceptor/telemetry.jsonl` (honoring `$DSH_HOME`), with `callId` correlation and full-precision `scores` for calibration replays; the log rotates at 20 MB. `/jev-stats` aggregates per hook, `/jev-log` shows per-decision detail, and the Web panel charts it all.
- **Calibratable, not guessed.** `/jev-calibrate` replays your shadow telemetry through the *same* decision matrix and suggests threshold moves (±0.05 steps, ≥30 samples for routine moves — ≥10 once a mis-approval danger signal appears, tighten-only; injection thresholds never relaxed, nothing auto-applied).

The offline suite covers connection changes, transport isolation, cross-session call ID collisions, and pre-approval evidence.

## Configure

Everything is a config field — timeouts, cooldown, concurrency, cache, per-hook thresholds, tool lists — see the `Config` schema in `src/config.ts`. Notable defaults:

- read-only tools (`read`, `read_image`, `grep`, `glob`, `todo_write`) short-circuit with **zero cost**;
- the Auto permission preset is left entirely to `auto-review` (no double review, no double billing);
- the pre-approval allowlist starts **empty** — until you name tools in `preapproveToolAllowlist`, nothing is ever auto-approved.

**Stagnation detection** (v0.5, opt-in, default off) — dsh's repeat-tool-reminder only catches *exact* repeats; a doomed retry loop that varies its arguments is invisible to it. When the same tool fails ≥4 times with different arguments, one Jev fan-out judges "no progress + same failure mode"; on high confidence (enforce mode only — shadow logs the would-be alert in telemetry) a plugin-notice reminder tells the agent to stop and change strategy (observe-and-enrich — never vetoes a result):

```yaml
    stagnationEnabled: true        # default false
    stagnationTriggerCount: 4      # failed varied attempts before judging
    stagnationConfidenceMin: 0.85  # both nouls must clear this to alert
    stagnationCooldownMs: 300000   # one alert per 5 minutes per tool
```

Semantic session retention lives on its own row (disabled and byte-for-byte stock until you arm it):

```yaml
- id: jev-session-reference
  config:
    sessionReferenceEnabled: true   # false (default) = pure passthrough
    mode: shadow                    # records would-be retention, renders stock FIFO
    provider: openrouter
    apiKeyEnv: OPENROUTER_API_KEY
```

The OpenRouter preset uses the [System One endpoint](https://openrouter.ai/docs/api/api-reference/systemone/submit-a-system-one-request), pins Jev 1.14, and reads `OPENROUTER_API_KEY` by default. TypeSafe uses `TYPESAFE_API_KEY`. Set `endpoint`, `model`, or `apiKeyEnv` explicitly to override a preset.

```yaml
    provider: openrouter
    apiKeyEnv: OPENROUTER_API_KEY
```

In the Jev panel, choose a provider, save the connection, and test it. A provider or origin change uses the new credential reference and clears any API key previously saved in the panel. Enter the corresponding key for the new connection if needed. A custom connection takes a full HTTP(S) endpoint, model ID, and credential reference. Configure session reference separately under `jev-session-reference`.

### Local System One service

Run a server with `/v1/systemone` on the DSH host. For example, serve Laya with llama.cpp. [llama.cpp server](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md#post-v1systemone-typesafe-compatible-system-one-api) · [Laya GGUF](https://huggingface.co/ggml-org/Laya-GGUF)

```sh
llama-server -hf ggml-org/Laya-GGUF --alias laya --host 127.0.0.1 --port 8080
```

In Jev's Settings, select the local service and discover models, or enter an ID by hand. Save the connection, then test it in the panel or run `/jev-test`. One synthetic request checks `choice`, `noul`, and `score`. Guard and pre-approval use the first two primitives. Session retention and image scoring use `score`. Use shadow mode to evaluate decision quality on your workload.

For direct profile configuration:

```yaml
- id: jev-interceptor
  config:
    enabled: true
    mode: shadow
    provider: local
    endpoint: http://127.0.0.1:8080/v1/systemone  # the default endpoint
    model: laya
```

Local mode connects directly to the DSH host's loopback interface, needs no API key and runs independently of the cloud cost limit. With containerized DSH, loopback means the container's network namespace. For servers that require authentication, use a custom connection and configure its credential. Use a distinct serving alias for each model or weights version to keep their telemetry identifiable. If the log shows timeouts on slower hardware, set `timeoutMs` in the profile based on the observed decision latency.

Impact reports distinguish reported costs, direct Typesafe estimates, and missing prices. The daily limit counts reported and estimable spend; set a provider-side limit if your proxy does not report costs.

To compare Jev 1.14 and 1.16 without affecting live approvals, build the source checkout and run `node scripts/shadow-replay.mjs --send ./redacted-fixtures.json [plugin-config.json]` with `TYPESAFE_API_KEY` set. This sends the explicitly supplied fixtures to Typesafe twice and incurs API costs. It does not read sessions, run tools, change plugin settings, or recommend a model switch. The optional config supplies the same thresholds to both models.

See `scripts/shadow-fixtures.example.json` for the fixture format. For `guard`, labels are `delegate`, `ask`, or `deny`. For `preapprove`, labels are `auto-approve` or `human`; include `reason` to model an approval request that has already passed the evidence gate. Use only redacted inputs you consent to send.

### Find prior fixes and cite their sessions

```text
/jev-find ECONNRESET
/jev-find --semantic ECONNRESET :: Find the verified proxy fix
```

`/jev-find` searches other sessions with the current working directory through DSH's full-text index. The error code finds the matches, and the optional intent reranks that same batch. Results show an excerpt, its event number, and the original keyword rank for reranked items. Paste a `dsh-session:…` reference into the composer to cite a result. [DSH session search index](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/session-query/session-query-sqlite/README.md)

Keyword search stays in DSH. With `--semantic`, the configured decision provider receives the intent and bounded titles and excerpts for up to 12 candidates. Timeouts, provider failures, or near-tied scores preserve keyword order. Reranking latency and spend appear in Jev's stats and decision log.

## Development

### Develop against local DSH Web

From the repository root, link the checkout into the Web profile and watch both bundles.

```sh
npm ci
npm run build
dsh plugin --profile web add "$PWD"
npm run dev:web
```

Keep the watcher running and start `dsh --profile web` in a second terminal. Open the login URL it prints and select **Jev 决策** in the sidebar. An existing Web instance can also use the link. Restart it once if the sidebar entry is missing after the initial link. With an npx-installed host, substitute `npx @deepseek-ai/dsh@0.4.0-rc.1` for `dsh`.

DSH mounts the host modules through the package's Cordis patch and loads `lib/client.js` through the `./client` export. The panel reads its host's `/api/jev-interceptor/*` endpoints. Refresh the Web page to pick up rebuilt browser code. Hosts with client HMR enabled may also update automatically. For server-side reloads, append the absolute path of this checkout's `lib` directory to `hmr.config.root` in the Web profile's `cordis.patch.yml`. Restart Web if the host reports a restart is required. Subsequent edits use the local link without publishing or reinstalling. Use `npm run preview:ui` for the standalone fixture-backed view.

```sh
npm install --legacy-peer-deps   # devDeps pin a current dsh API generation
npm run typecheck                # src + tests, against real @deepseek-ai types
npm test                         # vitest, including loopback integration tests
npm run build                    # tsc -> lib/
node scripts/smoke.mjs           # one real decision against a live provider
```

## Roadmap

See the [System-1 landscape and validation priorities](docs/jev-usage-points.md#november-2026-ecosystem-and-validation-priorities) for current integrations, comparison models, and candidates to validate on this plugin.

The approval loop (v0.1), semantic session retention (v0.2), image-offload pre-planning (v0.4), and stagnation detection (v0.5) are in. The verified next frontiers — where selection, not just safety, meets System-1 ([full catalog](docs/jev-usage-points.md)):

- **Content-aware model routing** — routine steps on the cheap route, deep work on the strong one
- **Worker-report verification** — when a subagent says "done", something checks

## License

[MIT](LICENSE)
